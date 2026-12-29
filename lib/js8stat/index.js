'use strict';

// JS8Stat features on the server: decodes heard traffic into records, keeps
// the live feed, builds and sends the operator's transmissions, and watches
// the things that decide whether traffic gets through without the internet:
// acknowledgements, airtime, who can hear whom (for relays), group activity,
// the PC clock, and JS8CALL group membership.

const { decode, encode, isGrid, baseCall, sameCall, cleanText, stripPrefixes, estimateAirtime, timeId } = require('./protocol');
const { parseSnrReport } = require('../station-store');
const { createFragmentAssembler } = require('./fragments');

// JS8CALL speed modes: label → value for MODE.SET_SPEED.
const SPEEDS = { slow: 4, normal: 0, fast: 1, turbo: 2, ultra: 8 };

const TX_GAP_MS      = 5_000;               // minimum time between transmissions
const ID_FIELDS      = { statrep: 'srId', incident: 'srId', alert: 'alertId', message: 'msgId' };
const HEAR_WINDOW    = 3 * 3600_000;        // who-hears-whom evidence is used for 3 hours
const DACK_WINDOW    = 30 * 60_000;         // a direct "ACK" counts for a message sent within 30 min
const CLOCK_WINDOW   = 15 * 60_000;         // clock check uses the last 15 minutes of decodes
const CLOCK_MIN      = 5;                   // …and needs at least this many
const CLOCK_WARN_S   = 1.0;                 // JS8CALL decodes suffer beyond about ±2 s
const CLOCK_BAD_S    = 2.0;
const DAY            = 24 * 3600_000;
const ACTIVITY_KEEP  = 7 * DAY;             // group activity kept for the roster
const GROUP_WARN_TX  = 3;                   // partial-only transmissions before warning
const SPEED_CACHE_MS = 20_000;

// Group calls that every JS8CALL station hears; never part of a roster or membership check.
const CHATTER_GROUPS = new Set(['@ALLCALL', '@HB', '@CQ']);

// Shown as the sender when JS8CALL missed the frame with the callsign.
const UNKNOWN_CALL = 'UNKNOWN';

const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Should we wait for an acknowledgement of this transmission? Stations in a group
 * may also ACK a group message, which is credited when it happens, but it is
 * optional, so its absence is never flagged.
 */
function expectsAck(rec) {
  if (rec.form) return !!rec.asMsg && !String(rec.target).startsWith('@');   // like a message, if sent as one
  if (rec.kind === 'statrep' || rec.kind === 'incident') return true;   // RRSR
  if (rec.kind === 'message') return !String(rec.target).startsWith('@'); // JS8CALL's automatic ACK
  return false;
}

/**
 * @param {object}   opts
 * @param {Function} opts.broadcast      send a payload to every browser
 * @param {object}   opts.records        record store (lib/js8stat/store.js)
 * @param {Function} opts.getMyStation   () → { callsign, grid }
 * @param {Function} opts.lookupStation  callsign → heard-station object or undefined
 * @param {Function} opts.sendToJS8      (type, value, params) → Promise; fire-and-forget command
 * @param {Function} opts.queryJS8       (type) → Promise of reply
 * @param {Function} opts.isConnected    () → is JS8CALL connected
 * @param {Function} [opts.onReportGrid] (callsign, grid, utc) for each report heard with a grid
 * @param {number}   [opts.feedSize]     live-feed lines kept
 * @param {Function} [opts.now]
 */
function createJS8Stat({
  broadcast, records, getMyStation, lookupStation = () => undefined,
  sendToJS8, queryJS8, isConnected = () => false, onReportGrid = () => {}, feedSize = 300, now = Date.now,
}) {
  const feed     = [];          // newest first
  const hears    = new Map();   // "A>B" → { a, b, snr, utc }: A decoded B
  const drift    = [];          // { utc, v } decode timing offsets, seconds
  const groups   = new Map();   // "@G" → { complete, partial } transmissions heard
  const activity = new Map();   // "@G" → Map(call → { utc, kind })
  let lastTx = 0;
  let clockSent = null;         // last clock status broadcast
  let clockSentAt = 0;
  let warningsSent = '';
  let speedCache = null;        // { value, at }
  let speedQuery = null;        // the question to JS8CALL being waited for

  const myCall = () => getMyStation().callsign;

  // ─── Live feed ──────────────────────────────────────────────────────────────

  function addFeedLine(line) {
    // A message heard both as a live event and again by a poll appears once.
    // One we pieced together may also be reported whole, spaced differently.
    const same = f => f.text === line.text ||
      ((f.assembled || line.assembled) && cleanText(f.text) === cleanText(line.text));
    const dup = feed.some(f => f.from === line.from && Math.abs(f.utc - line.utc) < 120_000 && same(f));
    if (dup) return;
    feed.unshift(line);
    if (feed.length > feedSize) feed.length = feedSize;
    broadcast({ type: 'CS_FEED', line });
  }

  // ─── Who hears whom (relay routing) ─────────────────────────────────────────

  function noteHears(a, b, snr, utc) {
    a = baseCall(a); b = baseCall(b);
    if (!a || !b || a === b || !Number.isFinite(utc)) return;
    const key = `${a}>${b}`;
    const prev = hears.get(key);
    if (!prev || utc >= prev.utc) hears.set(key, { a, b, snr: Number.isFinite(snr) ? snr : null, utc });
  }

  function pruneHears() {
    const cutoff = now() - HEAR_WINDOW;
    for (const [k, e] of hears) if (e.utc < cutoff) hears.delete(k);
  }

  /** Forget what is too old to use. Called now and then, as the map may run for months. */
  function prune() {
    pruneHears();
    const cutoff = now() - ACTIVITY_KEEP;
    for (const [g, members] of activity) {
      for (const [c, a] of members) if (a.utc < cutoff) members.delete(c);
      if (!members.size) { activity.delete(g); groups.delete(g); }
    }
  }

  /**
   * Can we reach `target` directly, and if not, which stations could relay?
   * A relay R is useful when R can hear us and the target can hear R.
   * Reports in that direction (from SNR reports) count most; hearing in the
   * opposite direction is used as weaker evidence, as HF paths are often,
   * but not always, two-way.
   */
  function routes(target) {
    pruneHears();
    const me = baseCall(myCall());
    const T  = baseCall(target);
    const get = (a, b) => hears.get(`${a}>${b}`) || null;
    const ago = e => Math.round((now() - e.utc) / 60_000);
    const link = (e, dir) => e && { dir, snr: e.snr, minutesAgo: ago(e) };

    const direct = { targetHearsMe: link(get(T, me), 'hears'), iHearTarget: link(get(me, T), 'heard') };

    const relays = [];
    const calls = new Set();
    for (const e of hears.values()) { calls.add(e.a); calls.add(e.b); }
    for (const R of calls) {
      if (!R || R === me || R === T) continue;
      const out = link(get(R, me), 'hears') || link(get(me, R), 'heard');     // us → R
      const inn = link(get(T, R), 'hears') || link(get(R, T), 'heard');       // R → target
      if (!out || !inn) continue;
      const strength = l => (l.snr ?? -20) + (l.dir === 'hears' ? 3 : 0) - l.minutesAgo / 30;
      relays.push({ call: R, toRelay: out, toTarget: inn, score: Math.round(Math.min(strength(out), strength(inn)) * 10) / 10 });
    }
    relays.sort((a, b) => b.score - a.score);
    return { target: T, direct, relays: relays.slice(0, 5) };
  }

  // ─── Clock check ────────────────────────────────────────────────────────────

  function clockStatus() {
    const cutoff = now() - CLOCK_WINDOW;
    while (drift.length && drift[0].utc < cutoff) drift.shift();
    if (drift.length < CLOCK_MIN) return { status: 'unknown', offset: null, samples: drift.length };
    const m = median(drift.map(d => d.v));
    const status = Math.abs(m) >= CLOCK_BAD_S ? 'bad' : Math.abs(m) >= CLOCK_WARN_S ? 'warn' : 'ok';
    return { status, offset: Math.round(m * 10) / 10, samples: drift.length };
  }

  function noteDrift(v, utc) {
    if (!Number.isFinite(v) || Math.abs(v) > 30) return;
    drift.push({ utc: Number.isFinite(utc) ? utc : now(), v });
    const c = clockStatus();
    const changed = !clockSent || c.status !== clockSent.status ||
      (c.offset !== null && Math.abs(c.offset - (clockSent.offset ?? 0)) >= 0.2 && now() - clockSentAt > 30_000);
    if (changed) { clockSent = c; clockSentAt = now(); broadcast({ type: 'CS_CLOCK', clock: c }); }
  }

  // ─── Groups: roster activity and JS8CALL membership ─────────────────────────

  function groupOf(text, from, kind, to) {
    if (kind === 'directed' && String(to).startsWith('@')) return String(to).toUpperCase();
    const { body } = stripPrefixes(cleanText(text), from);
    const m = body.match(/^(@[A-Z0-9]{2,12})\b/i);
    return m ? m[1].toUpperCase() : '';
  }

  function groupWarnings() {
    return [...groups].filter(([, s]) => s.complete === 0 && s.partial >= GROUP_WARN_TX).map(([g]) => g).sort();
  }

  /** `kind` 'log' (read back from JS8CALL's log) counts for the roster but says nothing about membership now. */
  function noteGroup(group, from, kind, utc, recKind) {
    if (!group || CHATTER_GROUPS.has(group)) return;
    // Membership: JS8CALL passes on whole group messages (RX.DIRECTED) only for
    // groups you have added. The first frame of every transmission also
    // arrives as activity, so partial-only traffic means you aren't in the group.
    const g = groups.get(group) || { complete: 0, partial: 0 };
    if (kind === 'directed') g.complete++;
    else if (kind === 'activity') g.partial++;
    groups.set(group, g);
    const w = groupWarnings().join(',');
    if (w !== warningsSent) { warningsSent = w; broadcast({ type: 'CS_GROUPS', warnings: groupWarnings() }); }

    // Roster: when each station was last heard on the group, and with what.
    const call = baseCall(from);
    if (!activity.has(group)) activity.set(group, new Map());
    const members = activity.get(group);
    const prev = members.get(call);
    // The first frame of a report arrives (as activity) before the whole report,
    // so a report heard within a minute of that frame upgrades it.
    const upgrade = recKind && prev && prev.kind === 'traffic' && Math.abs(utc - prev.utc) < 60_000;
    if (prev && prev.utc >= utc && !upgrade) return;
    const entry = { utc: Math.max(utc, prev?.utc || 0), kind: recKind || 'traffic' };
    members.set(call, entry);
    // Broadcast new stations, report kinds and minute-level changes; skip chatter repeats.
    if (!prev || upgrade || recKind || utc - prev.utc > 60_000) {
      broadcast({ type: 'CS_ACTIVITY', group, call, utc: entry.utc, kind: entry.kind });
    }
  }

  function activitySnapshot() {
    prune();
    return Object.fromEntries([...activity].map(([g, members]) => [g, Object.fromEntries(members)]));
  }

  // ─── Heard traffic ──────────────────────────────────────────────────────────

  /**
   * Called for every message heard (live events and polled activity).
   * `complete` is true when the text is a whole transmission.
   */
  function handleHeard({ from, to = '', text, kind, utc, freq, offset, snr, complete, tdrift }) {
    if (!from || !text) return;
    const live = kind === 'directed' || kind === 'activity';
    if (live) {
      addFeedLine({ utc, freq, offset, snr, from, text: String(text).replace(/\s*♢\s*$/, '').trim(), kind });
      noteDrift(tdrift, utc);
    }

    // Who hears whom: we decoded `from`; an SNR report means `from` decoded its addressee.
    if (Number.isFinite(snr)) noteHears(myCall(), from, snr, utc);
    const report = parseSnrReport(text, from);
    if (report) noteHears(from, report.to, report.snr, utc);

    const rec = decode(text, { from, myCall: myCall(), complete, utc });
    noteTraffic(rec, { from, to, text, kind, utc, freq, offset, snr });
  }

  /** Credit, count and keep one decoded message (`rec` is null for ordinary chatter). */
  function noteTraffic(rec, { from, to = '', text, kind, utc, freq, offset, snr }) {
    noteGroup(groupOf(text, from, kind, to), rec?.from || from, kind, utc, rec && rec.kind !== 'ack' ? rec.kind : '');
    if (!rec) return null;
    if (rec.kind === 'ack')  { records.ack(rec.call, rec.srId, rec.from); return null; }
    if (rec.kind === 'dack') { directAck(rec.from, utc, !!rec.via, rec.form); return null; }
    return storeReport(rec, { utc, freq, offset, snr }, kind === 'log');
  }

  /**
   * Messages from JS8CALL's own log (lib/js8call-log.js), heard while the map
   * was closed. Ones already kept are skipped. Returns how many records were added.
   */
  function catchUp(entries) {
    const cutoff = now() - records.keepMs;
    let added = 0;
    for (const e of entries) {
      if (e.utc < cutoff || sameCall(e.from, myCall())) continue;
      const rec = decode(e.text, { from: e.from, myCall: myCall(), complete: true, utc: e.utc });
      if (noteTraffic(rec, { ...e, kind: 'log' })) added++;
    }
    return added;
  }

  /** A station's grid square: as heard, else the one in its newest report. */
  function gridOf(call) {
    const heard = lookupStation(call)?.grid;
    if (isGrid(heard)) return heard;
    let newest = null;
    for (const r of records.records.values()) {
      if (r.grid && r.kind !== 'alert' && sameCall(r.from, call) && !(newest?.utc > r.utc)) newest = r;   // an alert's grid is where it applies
    }
    return newest?.grid || '';
  }

  /**
   * A form can be received more than once, whole or damaged. Its date code tells
   * which copies belong together (or its answers, if the code itself was lost);
   * the whole one replaces the others.
   */
  function copiesOf(rec, utc) {
    if (rec.from === UNKNOWN_CALL || !(rec.datecode || rec.form)) return [];
    const formOf = r => r.form || /^F!(\d{3})\b/i.exec(r.text || '')?.[1];
    return [...records.records.values()].filter(r => {
      if (r.source !== 'rf' || !sameCall(r.from, rec.from)) return false;
      if (formOf(r) && rec.form && formOf(r) !== rec.form) return false;   // two forms made in the same minute
      if (r.kind === 'message') return !!rec.datecode && String(r.text).toUpperCase().endsWith(`#${rec.datecode}`);
      if (r.datecode && rec.datecode) return r.datecode === rec.datecode;
      return (r.damaged || rec.damaged) && r.form === rec.form && r.answers === rec.answers && Math.abs(utc - r.utc) < DAY;
    });
  }

  /** Keep a heard report, alert or message. Returns the new record, or null if it was already kept. */
  function storeReport(rec, { utc, freq, offset, snr }, fromLog = false) {
    // Reports without a grid square (the older F! formats) take the station's own.
    if ((rec.kind === 'statrep' || rec.kind === 'incident') && !rec.grid) {
      const g = rec.from === UNKNOWN_CALL ? '' : gridOf(rec.from);
      if (g) { rec.grid = g; rec.gridFromStation = true; }
    }
    const copies = copiesOf(rec, utc);
    const known  = copies.some(r => r.form && (rec.partial || (rec.damaged && !r.damaged)));
    const added  = known ? null : records.add({ ...rec, utc, freq, offset, snr, source: 'rf', ...(fromLog && { log: true }) }, { fromLog });
    if (added) {
      for (const r of copies) {
        const worse = r.partial || (r.damaged && !rec.damaged) || (r.kind === 'message' && (rec.form || r.text === rec.received));
        if (worse) records.remove(r.id);
      }
    }
    if ((rec.kind === 'statrep' || rec.kind === 'incident') && rec.grid && !rec.gridFromStation && !rec.forwardedBy) {
      onReportGrid(rec.from, rec.grid, utc);
    }
    return added;
  }

  /**
   * Single frames, watched for group messages JS8CALL doesn't report whole. If it
   * does report one after all, the records and acknowledgements are the same ones.
   * Without a callsign the content is still useful: an RRSR names our report.
   */
  const handleFrame = createFragmentAssembler(({ from, text, utc, freq, offset, snr }) => {
    const sender = from || UNKNOWN_CALL;
    addFeedLine({ utc, freq, offset, snr, from: sender, text, kind: 'directed', assembled: true });
    const rec = decode(text, { from: sender, myCall: myCall(), complete: true, utc });
    if (!rec || rec.kind === 'dack') return;
    if (rec.kind === 'ack') records.ack(rec.call, rec.srId, baseCall(rec.from));
    else storeReport(rec, { utc, freq, offset, snr });
  });

  /**
   * JS8CALL's "ACK" from `call`: credit the latest message it can be answering, sent
   * either to that station or to a group (JS8CALL stations in the group ACK those too).
   * An ACK that came back through a relay is only ever for a message to a callsign.
   * A plain ACK is JS8CALL's answer to a MSG, so what was sent as one comes first.
   * One that names a form ("ACK F!104") is for the latest of those only.
   */
  function directAck(call, utc, relayed = false, form = '') {
    const sentAt = r => r.lastTx || r.utc;
    const isMsg  = r => r.kind === 'message' || /\sMSG\s/.test(r.wire || '');
    const better = (a, b) => (!form && isMsg(a) !== isMsg(b) ? isMsg(a) : sentAt(a) > sentAt(b));
    let match = null;
    for (const r of records.records.values()) {
      if ((r.kind !== 'message' && !r.form) || r.source !== 'sent') continue;
      if (form && r.form !== form) continue;
      const toGroup = String(r.target).startsWith('@');
      if (toGroup ? relayed : !sameCall(r.target, call)) continue;
      // No early allowance for groups: a repeat of an ACK for the previous
      // message must not count for one sent just after it.
      const age = utc - sentAt(r);
      if (age > DACK_WINDOW || age < (toGroup ? 0 : -60_000)) continue;
      if (!match || better(r, match)) match = r;
    }
    if (match) records.addAck(match.id, baseCall(call));
  }

  // ─── Transmitting ───────────────────────────────────────────────────────────

  async function dialFrequency() {
    try {
      const reply = await queryJS8('RIG.GET_FREQ');
      const dial = Number(reply?.params?.DIAL);
      return Number.isFinite(dial) && dial > 0 ? dial : undefined;
    } catch { return undefined; }
  }

  const chosenSpeed = label => {
    const name = String(label || '').toLowerCase();
    return Object.hasOwn(SPEEDS, name) ? SPEEDS[name] : undefined;
  };

  /** Ask JS8CALL for its speed; null if it doesn't say. */
  async function askSpeed() {
    let value = null;
    try {
      const reply = await queryJS8('MODE.GET_SPEED');
      const v = Number(reply?.params?.SPEED ?? reply?.value);
      if (Number.isFinite(v)) value = v;
    } catch { /* JS8CALL not reachable or too old */ }
    speedCache = { value, at: now() };   // also a failure, so that not every preview waits for one
  }

  /** The speed a transmission will use: the one chosen, else JS8CALL's current speed. */
  async function speedFor(label) {
    const chosen = chosenSpeed(label);
    if (chosen !== undefined) return { value: chosen, source: 'chosen' };
    const fresh = speedCache && now() - speedCache.at < (speedCache.value === null ? 60_000 : SPEED_CACHE_MS);
    if (!fresh) await (speedQuery ||= askSpeed().finally(() => { speedQuery = null; }));   // previews share one question
    return speedCache.value === null ? { value: 0, source: 'assumed' } : { value: speedCache.value, source: 'js8call' };
  }

  async function airtimeFor(text, label) {
    const s = await speedFor(label);
    return { ...estimateAirtime(text, s.value), speedSource: s.source };
  }

  function checkCanSend(t) {
    if (!isConnected()) throw new Error('JS8CALL is not connected');
    if (t - lastTx < TX_GAP_MS) throw new Error('Please wait a few seconds between transmissions');
  }

  async function transmit(text, speedLabel) {
    const speed = chosenSpeed(speedLabel);
    if (speed !== undefined) {
      await sendToJS8('MODE.SET_SPEED', '', { SPEED: speed });
      speedCache = { value: speed, at: now() };
    }
    const freq = await dialFrequency();
    await sendToJS8('TX.SEND_MESSAGE', text);
    return freq;
  }

  /**
   * Handle a form from the browser.
   *   action 'preview' → { text, airtime }        (nothing sent or stored)
   *   action 'save'    → { text, record }          (stored, not sent)
   *   action 'send'    → { text, record }          (sent, then stored)
   * Throws an Error with an operator-readable message on any problem.
   *
   * `data.replaceId` names a saved draft the form was reopened from; once the
   * new version is saved or sent, the draft is removed so no duplicate is left.
   */
  async function submit({ action, form, data = {} }) {
    const me = getMyStation();
    const t  = now();
    let { text, record } = encode(form, data, { myCall: me.callsign, now: t });
    if (action === 'preview') return { text, airtime: await airtimeFor(text, data.speed) };

    // Only one of our own unsent drafts can be replaced.
    const draft = records.records.get(Number(data.replaceId));
    const replaceable = r => r && r.source === 'saved' && r.kind === record.kind && r.form === record.form;

    // IDs are the hour and minute, so two records started in the same minute
    // would share one and the second would be lost as a "duplicate". A new
    // record that clashes with one already kept today gets the next free ID.
    const idField = ID_FIELDS[form];
    const clash = rec => { const d = records.findDuplicate({ ...rec, utc: t }); return d && !replaceable(d); };
    if (idField && clash(record)) {
      for (let k = 1; k < 24 * 60; k++) {
        const id = timeId(t + k * 60_000);
        if (!clash({ ...record, [idField]: id })) {
          ({ text, record } = encode(form, { ...data, [idField]: id }, { myCall: me.callsign, now: t }));
          break;
        }
      }
    }
    const dropDraft = fields => {
      if (replaceable(draft)) records.remove(draft.id);
      // A draft saved earlier under the same ID (same day) becomes this one, too.
      const same = records.findDuplicate(fields);
      if (replaceable(same)) records.remove(same.id);
    };

    if (action === 'save') {
      if (form === 'ack' || form === 'ask') throw new Error('This can only be transmitted');
      const fields = { ...record, utc: t, source: 'saved' };
      dropDraft(fields);
      return { text, record: records.add(fields) };
    }

    if (action !== 'send') throw new Error(`Unknown action "${action}"`);
    checkCanSend(t);
    lastTx = t;
    const freq = await transmit(text, data.speed);

    if (form === 'ack') {
      if (record.kind === 'dack') {
        const r = records.records.get(Number(data.recordId));
        if (r?.form && sameCall(r.from, record.target)) records.addAck(r.id, baseCall(me.callsign));
      } else records.ack(record.call, record.srId, me.callsign);
      return { text, record: null };
    }
    if (form === 'ask') {
      const r = records.records.get(Number(data.recordId));
      return { text, record: r?.source === 'rf' ? records.update(r.id, { asked: record.asked, askedAt: t }) : null };
    }
    // `wire` keeps the exact transmitted text, so the record can be resent unchanged.
    const fields = { ...record, utc: t, freq, source: 'sent', wire: text, lastTx: t, resends: 0, ackExpected: expectsAck(record) };
    dropDraft(fields);   // the saved draft becomes the sent record
    return { text, record: records.add(fields) };
  }

  /**
   * Send one of our transmitted records again, unchanged (same ID, so stations
   * that already have it ignore the repeat). `preview` only returns the text.
   */
  async function resend(id, { speed, preview = false } = {}) {
    const rec = records.records.get(Number(id));
    const text = rec && rec.source === 'sent' && rec.wire;
    if (!text) throw new Error('Only records transmitted from this station can be resent');
    if (preview) return { text, airtime: await airtimeFor(text, speed) };
    const t = now();
    checkCanSend(t);
    lastTx = t;
    await transmit(text, speed);
    return { text, record: records.update(rec.id, { lastTx: t, resends: (rec.resends || 0) + 1 }) };
  }

  function snapshot() {
    return {
      records: records.list(), feed: [...feed], clock: clockStatus(),
      groupWarnings: groupWarnings(), activity: activitySnapshot(),
    };
  }

  return { handleHeard, handleFrame, catchUp, submit, resend, routes, snapshot, prune, clockStatus, groupWarnings, feed };
}

module.exports = { createJS8Stat, SPEEDS, expectsAck };
