'use strict';

// JS8Stat's message formats: decoding what is heard and encoding what we send.
//
// JS8Stat is part of JS8CALL Map. It is not CommStat and not affiliated with
// it, but it uses the same plain-text formats that CommStat stations exchange
// over JS8CALL, so the two can read each other's traffic. This file is an
// independent implementation written from the formats themselves:
//
//   StatRep    @GROUP ,GRID,SCOPE,ID,STATUS12,REMARKS,{&%}     ("+" = all green)
//              forwarded copies end {F%} and carry the original sender's "CALL:" prefix
//   F!304      F!304 dddddddd comment #MDHM  (individual situation report)
//   F!301      F!301 ddddddddd comment #MDHM (field situation report, first digit = scope)
//   F!305      F!305 abcd DS[what] ST[area] GR[grid] AI[more] #MDHM    (awareness/alert report)
//   F!306      F!306 ab ST[XX] GR[grid] CT[place] comment #MDHM    (power stability report)
//   Request    CALL E? F!304                 (asks CALL for its F!304)
//   Repeat     CALL AGN?                     (JS8CALL: send your last message again)
//   F!104      F!104 abc ST[XX] GR[grid] FM[text] comment #MDHM    (SitRepNet situation report)
//   F!505      F!505 <32 answers> ST[XX] GR[grid] CT[place] comment #MDHM   (SitRepNet area assessment)
//   Incident   @GROUP ,GRID,TYPE,ID,PIN,MESSAGE,{##}   TYPE 6 = Event, 7 = Attack
//   Alert      @GROUP ,ID,COLOR,TITLE,MESSAGE,{%%}     COLOR 1 Yellow 2 Orange 3 Red 4 Black
//   Message    @GROUP MSG ,ID,TEXT,{^%}    (trailing + = request for info, - = reply)
//              @GROUP MSG text             (plain JS8 group message)
//   Ack        @GROUP RRSR CALL,ID         (acknowledges CALL's StatRep ID)
//   Form ack   CALL ACK F!104             (acknowledges CALL's F!104)
//   Relay      MYCALL> TEXT *DE* SENDER
//
// Internet-only variants ({&%3}, {%%3}, {^%3}, {#3}) never travel by radio
// honestly; the marker is normalised and the record treated as radio traffic.

// ─── Shared vocabulary ────────────────────────────────────────────────────────

/** Line break inside stored and transmitted text. */
const NEWLINE = '||';

/** The 12 StatRep conditions, in wire order. */
const STATUS_FIELDS = ['map', 'power', 'water', 'medical', 'comms', 'travel',
                       'internet', 'fuel', 'food', 'crime', 'civil', 'weather'];

/** 1 Green, 2 Yellow, 3 Red, 4 Unknown. */
const STATUS_VALUES = ['1', '2', '3', '4'];

/** Wire scope code → label. Code 5 is a retired value still seen from older stations. */
const SCOPES = { 1: 'My QTH', 2: 'Community', 3: 'County', 4: 'Region', 5: 'Other' };

const INCIDENT_TYPES = { 6: 'Event', 7: 'Attack' };

const ALERT_COLORS = { 1: 'Yellow', 2: 'Orange', 3: 'Red', 4: 'Black' };

// Hour letters for record IDs: A–Y without O (24 letters for 24 hours).
const HOUR_LETTERS = 'ABCDEFGHIJKLMNPQRSTUVWXY';

/** Is `key` one of a table's own codes? (Plain lookup would also find "constructor" and the like.) */
const isCode = (table, key) => Object.hasOwn(table, String(key));

/** Time-based record ID, e.g. 14:47 UTC → "Q47". */
function timeId(ms = Date.now()) {
  const d = new Date(ms);
  return HOUR_LETTERS[d.getUTCHours()] + String(d.getUTCMinutes()).padStart(2, '0');
}

/** Callsign without a /P, /M … suffix (or prefix), for comparisons. */
function baseCall(cs) {
  const parts = String(cs || '').toUpperCase().trim().split('/').filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return parts.reduce((best, p) => (/\d/.test(p) && p.length > best.length ? p : best), '') || parts[0];
}

const sameCall = (a, b) => !!a && !!b && baseCall(a) === baseCall(b);

const CALL_RE  = /^[A-Z0-9/]{3,12}$/;
const isCall   = s => CALL_RE.test(s) && /\d/.test(s) && /[A-Z]/.test(s);
const GRID_RE  = /^[A-R]{2}[0-9]{2}(?:[A-X]{2}(?:[0-9]{2})?)?$/;
const isGrid   = g => GRID_RE.test(String(g || '').toUpperCase());

// Group calls that carry ordinary band chatter rather than group traffic.
const CHATTER_GROUPS = new Set(['@ALLCALL', '@HB', '@CQ']);

// ─── Decoding ─────────────────────────────────────────────────────────────────

/**
 * Prepare received text for parsing: keep printable ASCII only (JS8CALL ends
 * messages with ♢, and garbled decodes contain other symbols), collapse
 * runs of spaces, and drop a trailing end-of-message "*".
 */
function cleanText(text) {
  return String(text || '')
    .replace(/[^ -~]+/g, ' ')
    .replace(/\s+\*\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Remove leading "CALL:" prefixes. JS8CALL's activity text starts with the
 * sender's, and some versions repeat it ("K1ABC: K1ABC: @GROUP …"). A prefix
 * naming someone other than the sender is the original author of a forwarded
 * report and is returned as `origin`.
 */
function stripPrefixes(text, from) {
  let body = text;
  let origin = '';
  for (let m; (m = body.match(/^([A-Z0-9/]{3,12}):\s+/i)); ) {
    const call = m[1].toUpperCase();
    if (!isCall(call)) break;
    if (!sameCall(call, from) && !origin) origin = call;
    body = body.slice(m[0].length);
  }
  return { body, origin };
}

/** Normalise internet-only markers to their radio form. */
function normaliseMarkers(s) {
  return s.replace(/\{&%3\}/g, '{&%}').replace(/\{%%3\}/g, '{%%}')
          .replace(/\{\^%3\}/g, '{^%}').replace(/\{#3\}/g, '{##}');
}

/** "@GROUP" / "CALL" at the start of a body, and what follows it. */
function splitTarget(body) {
  const m = body.match(/^(@?[A-Z0-9/]+)\s*(.*)$/i);
  return m ? { target: m[1].toUpperCase(), rest: m[2] } : { target: '', rest: body };
}

/** Fields between the first comma and a marker: ",A,B,C,{&%}" → ['A','B','C']. */
function fieldsBefore(body, marker) {
  const i = body.indexOf(marker);
  if (i < 0) return null;
  const head = body.slice(0, i);
  const c = head.indexOf(',');
  if (c < 0) return null;
  const inner = head.slice(c + 1).replace(/,\s*$/, '');
  return { prefix: head.slice(0, c).trim(), fields: inner.split(',') };
}

const joinRest = parts => parts.map(s => s.trim()).filter(Boolean).join(', ');

function parseStatRep(body) {
  const forwarded = body.includes('{F%}');
  const f = fieldsBefore(body, forwarded ? '{F%}' : '{&%}');
  if (!f || f.fields.length < 4) return null;
  const [grid, scope, id, rawStatus, ...rest] = f.fields.map(s => s.trim());
  const status = rawStatus === '+' ? '111111111111' : rawStatus;
  if (!/^[1-4]{12}/.test(status)) return null;
  return {
    kind:     'statrep',
    target:   splitTarget(f.prefix).target,
    grid:     isGrid(grid) ? grid.toUpperCase() : '',
    scope:    isCode(SCOPES, scope) ? scope : '1',
    srId:     id.toUpperCase().slice(0, 8),
    status:   status.slice(0, 12),
    remarks:  joinRest(rest),
    forwarded,
  };
}

function parseIncident(body) {
  const forwarded = body.includes('{F#}');
  const f = fieldsBefore(body, forwarded ? '{F#}' : '{##}');
  if (!f || f.fields.length < 4) return null;
  const [grid, type, id, pin, ...rest] = f.fields.map(s => s.trim());
  if (!isCode(INCIDENT_TYPES, type)) return null;
  return {
    kind:     'incident',
    target:   splitTarget(f.prefix).target,
    grid:     isGrid(grid) ? grid.toUpperCase() : '',
    type,
    srId:     id.toUpperCase().slice(0, 8),
    pinned:   pin === '1',
    remarks:  joinRest(rest),
    forwarded,
  };
}

// JS8Spotter's numbered forms (KF7MIX), including SitRepNet's (KN4AM):
//   F!nnn <one character per answer> TAG[text] … comment #date code
// They have no terminator, so callers must only pass whole transmissions.

/** Every form read here → what its answers look like. All but F!301 can also be sent. */
const FORM_ANSWERS = {
  104: /^[123][0EP][0E]$/,
  301: /^[1-4]{2}[1-5][1-4]{6}$/,
  304: /^[1-4][1-5][1-4]{3}[1-6][1-5][1-4]$/,
  305: /^[0-3][A-F][1-6][0-2]$/,
  306: /^[0-8][1-7]$/,
  505: /^[0-3X]{32}$/,
};

const F104_REPORTS = { E: 'Situation report active (F!304)', P: 'Power stability report active (F!306)' };
const F104_ALERT   = 'Alert report active (F!305)';

/** The code for a time, e.g. 29 Dec 00:00 UTC → "L2AA" (minutes round down to even). */
function encodeDatecode(ms) {
  const d = new Date(ms);
  const c = n => (n < 26 ? String.fromCharCode(65 + n) : String(n - 26));
  return c(d.getUTCMonth()) + c(d.getUTCDate() - 1) + c(d.getUTCHours()) + c(d.getUTCMinutes() >> 1);
}

// F!505 answers (question numbers) behind each StatRep condition. Questions on
// sewage, trash and the economy have no matching condition.
const F505_CONDITIONS = {
  power: [7, 8, 9], water: [1, 2], medical: [23, 24, 25], comms: [11, 12, 13, 14], travel: [20, 21, 22],
  internet: [10], crime: [26, 27, 28], civil: [29, 30, 31, 32],
};

/**
 * "#MDHM", when the sender prepared the form (UTC, 2-minute steps, no year):
 * the date with that month and day nearest to when it was heard.
 */
function decodeDatecode(code, heardAt) {
  const m = /^([A-L])([A-Z0-4])([A-X])([A-Z0-3])$/.exec(String(code).toUpperCase());
  if (!m) return null;
  const at = c => (/\d/.test(c) ? 26 + Number(c) : c.charCodeAt(0) - 65);
  const year = new Date(heardAt).getUTCFullYear();
  const times = [year - 1, year, year + 1].map(y => Date.UTC(y, at(m[1]), at(m[2]) + 1, at(m[3]), at(m[4]) * 2))
    .filter(t => new Date(t).getUTCMonth() === at(m[1]));   // no 31 June
  times.sort((a, b) => Math.abs(a - heardAt) - Math.abs(b - heardAt));
  return times.length ? times[0] : null;
}

/**
 * The twelve conditions from F!505's answers (3 normal … 0 critical, X unknown).
 * Each condition shows its worst answer, so averaging never hides a problem;
 * the map pin is the average of all answers, as in SitRepMapper.
 */
function f505Status(answers) {
  const known = qs => qs.map(q => answers[q - 1]).filter(a => a !== 'X').map(Number);
  const color = v => (v >= 3 ? '1' : v >= 2 ? '2' : '3');
  const all = known([...answers].map((_, i) => i + 1));
  return STATUS_FIELDS.map(k => {
    if (k === 'map') return all.length ? color(Math.round(all.reduce((a, b) => a + b, 0) / all.length)) : '4';
    const vals = known(F505_CONDITIONS[k] || []);
    return vals.length ? color(Math.min(...vals)) : '4';
  }).join('');
}

// F!304 and F!301 number their answers differently from question to question.
// Each answer as a status colour: 1 yes, 2 partly, 3 no, 4 unknown.
const SCALE4 = { 1: '1', 2: '2', 3: '3', 4: '4' };
const SCALE5 = { 1: '1', 2: '2', 3: '2', 4: '3', 5: '4' };
const SCALE6 = { 1: '1', 2: '2', 3: '2', 4: '2', 5: '3', 6: '4' };
const SERVICES = ['landline', 'cell', 'media', 'internet', 'water', 'power', 'gas', 'noaa'];
const F304_SCALES = [SCALE4, SCALE5, SCALE4, SCALE4, SCALE4, SCALE6, SCALE5, SCALE4];
const F301_SCALES = [SCALE4, SCALE5, SCALE4, SCALE4, SCALE4, SCALE4, SCALE4, SCALE4];
const YESNO = { 1: 'Yes', 2: 'Limited', 3: 'No', 4: 'Unknown' };
const CELL_PARTLY  = { 2: 'Calls only', 3: 'Texts only' };
const POWER_PARTLY = { 2: 'Commercial only', 3: 'Commercial and backup, limited', 4: 'Backup only' };

/** F!304, or F!301 (the same questions after a scope answer). */
function servicesReport(form, answers, comment) {
  const is301 = form === '301';
  const digits = [...(is301 ? answers.slice(1) : answers)];
  const color = {};
  SERVICES.forEach((k, i) => { color[k] = (is301 ? F301_SCALES : F304_SCALES)[i][digits[i]]; });
  // Overall pin: the sum of the colours (unknown counted as 1) shows how degraded
  // things are. Anything out besides the landline is never shown as all green.
  const score = SERVICES.reduce((n, k) => n + (color[k] === '4' ? 1 : Number(color[k])), 0);
  const out = SERVICES.some(k => k !== 'landline' && color[k] === '3');
  const values = { map: score > 12 ? '3' : score > 10 || out ? '2' : '1', power: color.power, water: color.water,
                   comms: color.cell, internet: color.internet };
  const notes = [`F!${form}`];
  if (!is301) notes.push(`Landline = ${YESNO[color.landline]}`);
  if (CELL_PARTLY[digits[1]]) notes.push(`Cell = ${CELL_PARTLY[digits[1]]}`);
  if (!is301 && POWER_PARTLY[digits[5]]) notes.push(`Power = ${POWER_PARTLY[digits[5]]}`);
  notes.push(`AM/FM/TV = ${YESNO[color.media]}`, `Nat Gas = ${YESNO[color.gas]}`, `NOAA = ${YESNO[color.noaa]}`);
  return { scope: is301 ? answers[0] : '1', status: STATUS_FIELDS.map(k => values[k] || '4').join(''),
           remarks: notes.join(', ') + (comment ? ` - ${comment}` : '') };
}

// F!306 answers: [power condition's colour, short text]. An outage of two hours or
// more, or power that can't be relied on, is red, as in F!505.
const F306_POWER = {
  0: ['1', 'Power normal'], 1: ['2', 'Power failed under 5 min'], 2: ['2', 'Power failed 5 min to 2 h'],
  3: ['3', 'Power failed 2 to 24 h'], 4: ['3', 'Power failed 24 h or longer'], 5: ['3', 'Power unreliable, multiple failures'],
  6: ['2', 'Rolling brownouts, planned'], 7: ['3', 'Rolling blackouts, planned'], 8: ['3', 'Total power failure'],
};
const F306_STATION = {
  1: 'Station battery 24 h+, can recharge', 2: 'Station battery 48 h+, can recharge', 3: 'Station battery 72 h+, can recharge',
  4: 'Station battery 24 h+, no charging', 5: 'Station battery 48 h+, no charging', 6: 'Station battery 72 h+, no charging',
  7: 'Station battery under 24 h or none',
};

// F!305 has no colour of its own; its time frame gives one.
const F305_COLORS = { 0: '1', 1: '1', 2: '2', 3: '3' };

/** Read a numbered form, or return null when it isn't one we know or its answers are garbled. */
function parseForm(body, heardAt) {
  const m = body.match(/^(.*?)\bF!(\d{3})\s+(\S+)\s*(.*)$/i);
  if (!m) return null;
  const [, head, form] = m;
  const answers = m[3].toUpperCase();
  if (!FORM_ANSWERS[form]?.test(answers)) return null;

  let rest = m[4].replace(/>\]$/, '').replace(/\{[0-9A-F]+\}|\[CRC:[^\]]*\]/gi, ' ');   // checksums
  const tags = {};
  rest = rest.replace(/\b(ST|GR|CT|FM|DS|AI)\[([^\]]*)\]/gi, (_, k, v) => { tags[k.toUpperCase()] = v.trim().toUpperCase(); return ' '; });
  let datecode = '', prepared = null;
  rest = rest.replace(/#([A-L][A-Z0-4][A-X][A-Z0-3])\b/i, (_, c) => {
    datecode = c.toUpperCase(); prepared = decodeDatecode(datecode, heardAt); return ' ';
  });
  const comment = rest.replace(/\s+/g, ' ').trim();
  const grid    = (tags.GR || '').slice(0, 6);   // up to 10 characters; the map uses 6
  const target  = splitTarget(head).target;
  const common  = {
    form, answers, datecode, ...(prepared && { prepared }),
    target: target.startsWith('@') || isCall(target) ? target : '',
    grid:   isGrid(grid) ? grid : '',
    ...(/\sMSG\s*$/i.test(head) && { asMsg: true }),
  };
  if (form === '305') {
    return { kind: 'alert', ...common, alertId: '', color: F305_COLORS[answers[0]], title: tags.DS || '',
             place: tags.ST || '', message: [tags.AI, tags.FM, comment].filter(Boolean).join(NEWLINE) };
  }

  const state = /^[A-Z]{2}$/.test(tags.ST || '') ? tags.ST : '';
  const rec = { kind: 'statrep', ...common, state, place: tags.CT || '', comment, scope: '', srId: '', forwarded: false };
  if (form === '304' || form === '301') return { ...rec, ...servicesReport(form, answers, comment) };

  const unknown = n => '4'.repeat(n);
  let status, notes = [];
  if (form === '505') status = f505Status(answers);
  else if (form === '306') {
    // Only the power condition is known; the overall one is left to other reports.
    status = '4' + F306_POWER[answers[0]][0] + unknown(STATUS_FIELDS.length - 2);
    notes  = [F306_POWER[answers[0]][1], F306_STATION[answers[1]]];
  } else {
    status = answers[0] + unknown(STATUS_FIELDS.length - 1);
    notes  = [F104_REPORTS[answers[1]], answers[2] === 'E' && F104_ALERT].filter(Boolean);
    rec.flags = notes;
  }
  return { ...rec, status,
           remarks: [[tags.CT, state].filter(Boolean).join(' '), ...notes, tags.FM, comment].filter(Boolean).join(NEWLINE) };
}

const FORM_END_AGE = 7 * 24 * 3600_000;   // forms may be repeated for days

/**
 * What is left of a numbered form when its start was lost on the air, e.g.
 * "@SITREP [LA] GR[EM40UP] #L2BO": sender, place and time, but no form number or
 * answers. It is known by the date code at its end, which must name a recent time.
 */
function parseFormEnd(body, heardAt) {
  const m = body.match(/^(@?[A-Z0-9/]+)\s+(?:MSG\s+)?(.*?)\s*#([A-L][A-Z0-4][A-X][A-Z0-3])$/i);
  const prepared = m && decodeDatecode(m[3], heardAt);
  if (!prepared || prepared > heardAt + 3600_000 || prepared < heardAt - FORM_END_AGE) return null;
  const tag = name => (m[2].match(new RegExp(`\\b${name}\\[([^\\]]*)\\]`, 'i'))?.[1] || '').trim().toUpperCase();
  const grid  = tag('GR').slice(0, 6);
  const state = (tag('ST') || m[2].match(/^T?\[([A-Z]{2})\]/i)?.[1] || '').toUpperCase();   // "ST[LA]" cut to "[LA]"
  return {
    kind: 'statrep', partial: true, form: '', answers: '', datecode: m[3].toUpperCase(), prepared, target: m[1].toUpperCase(),
    grid: isGrid(grid) ? grid : '', state: /^[A-Z]{2}$/.test(state) ? state : '', place: tag('CT'),
    status: '4'.repeat(STATUS_FIELDS.length), scope: '', srId: '', forwarded: false,
    received: afterTarget(body), remarks: `Start of the form not received. Rest: ${m[2] || 'nothing'}`,
  };
}

/** The text after "@GROUP" or "@GROUP MSG". */
const afterTarget = body => body.replace(/^\S+\s+(?:MSG\s+)?/i, '');

/** JS8CALL puts a mark where it missed part of a message: "…", or "*" if set so. The end mark (♢ or " *") is no gap. */
const hasGap = text => /[*…]/.test(String(text).replace(/\*DE\*/gi, ' ').replace(/(?:♢|\s\*)\s*$/, ''));

/** Was part of this message lost on the air? A cut form can also be told by half a [TAG], or answers that can't be right. */
function isDamaged(text, body, rec) {
  if (rec.partial || hasGap(text)) return true;
  if (rec.form) return /[[\]]/.test(body.replace(/>\]$/, '').replace(/\[[^[\]]*\]/g, ' '));
  const garbled = /^F!(\d{3})\s+\S*\d/i.exec(rec.text || '');
  return !!garbled && isCode(FORM_ANSWERS, garbled[1]);
}

/** "CALL E? F!304": a JS8Spotter station asking for one of our reports. */
function parseFormRequest(body) {
  const m = body.match(/^(@?[A-Z0-9/]+)\s+E\?\s+F!(\d{3})$/i);
  return m ? { kind: 'message', target: m[1].toUpperCase(), msgId: '', text: `E? F!${m[2]}`, rfi: 1, request: m[2] } : null;
}

function parseAlert(body) {
  const f = fieldsBefore(body, '{%%}');
  if (!f) return null;
  const parts = f.fields.map(s => s.trim());
  let id = '', color, title, message;
  if (parts.length >= 4 && !/^\d+$/.test(parts[0]) && /^[1-4]$/.test(parts[1])) {
    [id, color, title] = parts;
    message = parts.slice(3).join(', ');
  } else if (parts.length >= 3 && /^[1-4]$/.test(parts[0])) {
    [color, title] = parts;          // older form without an ID
    message = parts.slice(2).join(', ');
  } else {
    return null;
  }
  let target = splitTarget(f.prefix).target;
  if (target === 'LRT') target = '';
  return { kind: 'alert', target, alertId: id.toUpperCase().slice(0, 8), color, title, message };
}

function parseMessage(body, complete) {
  // Structured: @GROUP MSG ,ID,TEXT,{^%}   (MSG keyword optional when the terminator is present)
  let m = body.match(/^(@?[A-Z0-9/]+)\s+(?:MSG\s+)?,([^,]+),(.+?)\s*,?\s*\{\^%\}([+-])?/i);
  if (m) {
    return { kind: 'message', target: m[1].toUpperCase(), msgId: m[2].trim().toUpperCase().slice(0, 8),
             text: m[3].trim(), rfi: m[4] === '+' ? 1 : m[4] === '-' ? 2 : 0 };
  }
  // Without a terminator we can't tell a finished message from a partial
  // frame, so only complete transmissions are accepted from here on.
  if (!complete) return null;
  m = body.match(/^(@?[A-Z0-9/]+)\s+MSG\s+(.+)$/i);
  if (m) return { kind: 'message', target: m[1].toUpperCase(), msgId: '', text: m[2].trim(), rfi: 0 };
  // A plain conversational group message long enough to carry content.
  m = body.match(/^(@[A-Z0-9/]+)\s+(.+)$/i);
  if (m && m[2].trim().length > 17 && !CHATTER_GROUPS.has(m[1].toUpperCase()) &&
      !/\b(HEARTBEAT|SNR\??|ACK|CQ)\b/i.test(m[2])) {
    return { kind: 'message', target: m[1].toUpperCase(), msgId: '', text: m[2].trim(), rfi: 0 };
  }
  return null;
}

function parseAck(body) {
  const m = body.match(/^(@?[A-Z0-9/]+)\s+RRSR\s+([A-Z0-9/]{3,12}),\s*([A-Z0-9]{2,8})\.?$/i);
  return m ? { kind: 'ack', target: m[1].toUpperCase(), call: m[2].toUpperCase(), srId: m[3].toUpperCase() } : null;
}

function parseRelay(body) {
  const m = body.match(/^([A-Z0-9/]+)>\s+(.+?)\s+\*DE\*\s+([A-Z0-9/]+)$/i);
  if (!m || /^ACK$/i.test(m[2].trim())) return null;
  return { kind: 'relay', to: m[1].toUpperCase(), text: m[2].trim(), sender: m[3].toUpperCase() };
}

/**
 * Decode one heard message.
 *
 * @param {string} text      the message text as JS8CALL gave it
 * @param {object} ctx
 * @param {string} ctx.from      sender callsign
 * @param {string} ctx.myCall    our callsign ('' if unknown)
 * @param {boolean} ctx.complete true when this is a whole transmission
 *                               (RX.DIRECTED, or text ending in JS8CALL's ♢)
 * @param {number} [ctx.utc]     when it was heard (epoch ms)
 * @returns {object|null} the decoded record, or null when it isn't status traffic
 *          traffic for a group or for us
 */
function decode(text, { from = '', myCall = '', complete = false, utc = Date.now() } = {}) {
  from = String(from).toUpperCase();
  const cleaned = cleanText(text);
  if (!cleaned) return null;
  const { body: raw, origin } = stripPrefixes(cleaned, from);
  const body = normaliseMarkers(raw);
  const forMe = t => !!myCall && sameCall(t, myCall);
  const relevant = t => (t && t.startsWith('@')) || forMe(t);

  // "MYCALL ACK F!104": our form was received.
  const formAck = body.match(/^([A-Z0-9/]+)\s+ACK\s+F!(\d{3})\.?$/i);
  if (formAck) return forMe(formAck[1]) ? { kind: 'dack', target: formAck[1].toUpperCase(), from, form: formAck[2] } : null;

  let rec = null;
  // The first F! code is the form; later ones are part of its comment.
  const form = body.match(/\bF!(\d{3})\b/i)?.[1];
  if (body.includes('{&%}') || body.includes('{F%}'))      rec = parseStatRep(body);
  else if (body.includes('{##}') || body.includes('{F#}')) rec = parseIncident(body);
  else if (complete && form && !/\*DE\*/.test(body)) {
    rec = parseFormRequest(body) || parseForm(body, utc) || parseMessage(body, complete);   // garbled: keep the text
    // Situation reports are of use to everyone listening, whoever they were sent to.
    if ((rec?.form === '304' || rec?.form === '301') && !relevant(rec.target)) rec.target = '';
  }
  else if (body.includes('{%%}'))                          rec = parseAlert(body);
  else if (/\sRRSR\s/i.test(body))                         rec = parseAck(body);
  else if (/\*DE\*/.test(body)) {
    // Relayed acknowledgement: "MYCALL> ACK *DE* TARGET" — TARGET got our relayed message.
    const ack = body.match(/^([A-Z0-9/]+)>\s+ACK\s+\*DE\*\s+([A-Z0-9/]+)$/i);
    if (ack) return forMe(ack[1]) ? { kind: 'dack', target: ack[1].toUpperCase(), from: ack[2].toUpperCase(), via: from } : null;
    const r = parseRelay(body);
    if (r && forMe(r.to)) {
      return { kind: 'message', from: r.sender, target: r.to, msgId: '', rfi: 0,
               text: `${r.text} - Relayed by: ${from}`, ...(hasGap(text) && { damaged: true }) };
    }
    return null;
  } else if (/^[A-Z0-9/]+\s+ACK$/i.test(body)) {
    // JS8CALL's automatic reply to a directed message: "MYCALL ACK".
    const t = body.split(/\s+/)[0].toUpperCase();
    return forMe(t) ? { kind: 'dack', target: t, from } : null;
  } else {
    rec = (complete && parseFormEnd(body, utc)) || parseMessage(body, complete);
  }
  if (!rec) return null;

  // A report with no target (old F! formats) belongs to everyone listening.
  const anyone = (rec.kind === 'statrep' || rec.form) && !rec.target;
  if (!anyone && !relevant(rec.target)) return null;

  rec.from = from;
  if (rec.forwarded && origin) { rec.from = origin; rec.forwardedBy = from; }
  if (rec.kind !== 'ack' && isDamaged(text, body, rec)) { rec.damaged = true; rec.received = afterTarget(body); }
  return rec;
}

// ─── Encoding ─────────────────────────────────────────────────────────────────

// Characters CommStat-compatible stations accept in StatRep remarks and incident
// messages. Commas separate fields, so they are never allowed in those.
const REMARKS_DISALLOWED = /[^A-Za-z0-9*\-\s|.?!'/:()#@+=&]+/g;

const LIMITS = { remarks: 500, alertTitle: 20, alertMessage: 195, message: 500, incident: 500, comment: 120, place: 40, describe: 60 };

/** Free text for a StatRep or incident: newlines → "||", no commas or symbols. */
function cleanRemarks(text) {
  return String(text || '').replace(/\r\n|\r|\n/g, NEWLINE).replace(REMARKS_DISALLOWED, ' ')
    .replace(/[ \t]+/g, ' ').trim().toUpperCase();
}

/** Free text for alerts and messages: printable ASCII, newlines → "||". */
function cleanFree(text) {
  return String(text || '').replace(/\r\n|\r|\n/g, NEWLINE).replace(/[^ -~]+/g, ' ')
    .replace(/[{}]/g, ' ').replace(/[ \t]+/g, ' ').trim().toUpperCase();
}

/** "@GROUP" or a callsign; throws on anything else. */
function cleanTarget(t) {
  let s = String(t || '').trim().toUpperCase();
  if (!s) throw new Error('Choose a group or callsign to send to');
  if (/^[A-Z0-9]{2,12}$/.test(s) && !isCall(s)) s = '@' + s;   // bare group name
  if (/^@[A-Z0-9]{2,12}$/.test(s) || isCall(s)) return s;
  throw new Error(`"${t}" is not a valid group (@NAME) or callsign`);
}

const cleanId = (id, ms) => (/^[A-Y]\d{2}$/.test(String(id || '').toUpperCase()) ? String(id).toUpperCase() : timeId(ms));

function requireCall(myCall) {
  const c = String(myCall || '').toUpperCase();
  if (!isCall(c)) throw new Error('Your callsign is not known yet — is JS8CALL connected?');
  return c;
}

function requireGrid(grid) {
  const g = String(grid || '').trim().toUpperCase();
  if (!isGrid(g)) throw new Error('Enter a valid grid square, e.g. EM73 or EM73TU');
  return g;
}

function checkLength(text, max, what) {
  if (text.length > max) throw new Error(`${what} is ${text.length} characters; the limit is ${max}`);
}

/**
 * Turn a filled-in form into the text to transmit and the record to keep.
 * Throws an Error with an operator-readable message when the form is invalid.
 *
 * @param {'statrep'|'alert'|'message'|'incident'|'f104'|'f304'|'f305'|'f306'|'f505'|'ack'|'ask'} form
 * @param {object} data   the form fields
 * @param {object} ctx    { myCall, now }
 * @returns {{ text: string, record: object }}
 */
function encode(form, data = {}, { myCall, now = Date.now() } = {}) {
  const me = requireCall(myCall);
  switch (form) {
    case 'statrep': {
      const target = cleanTarget(data.target);
      const grid   = requireGrid(data.grid);
      const scope  = isCode(SCOPES, data.scope) && String(data.scope) !== '5' ? String(data.scope) : null;
      if (!scope) throw new Error('Choose a scope');
      const values = STATUS_FIELDS.map(k => String((data.status || {})[k] ?? ''));
      const missing = STATUS_FIELDS.filter((k, i) => !STATUS_VALUES.includes(values[i]));
      if (missing.length) throw new Error(`Choose a colour for: ${missing.join(', ')}`);
      const status  = values.join('');
      const remarks = cleanRemarks(data.remarks);
      checkLength(remarks, LIMITS.remarks, 'Remarks');
      const srId = cleanId(data.srId, now);
      const wire = status === '111111111111' ? '+' : status;
      return {
        text:   `${me}: ${target} ,${grid},${scope},${srId},${wire},${remarks},{&%}`,
        record: { kind: 'statrep', from: me, target, grid, scope, srId, status, remarks, forwarded: false },
      };
    }
    case 'incident': {
      const target = cleanTarget(data.target);
      const grid   = requireGrid(data.grid);
      const type   = isCode(INCIDENT_TYPES, data.type) ? String(data.type) : null;
      if (!type) throw new Error('Choose Event or Attack');
      const remarks = cleanRemarks(data.remarks);
      if (!remarks) throw new Error('Describe the incident');
      checkLength(remarks, LIMITS.incident, 'Message');
      const srId = cleanId(data.srId, now);
      const pin  = data.pinned ? '1' : '0';
      return {
        text:   `${me}: ${target} ,${grid},${type},${srId},${pin},${remarks},{##}`,
        record: { kind: 'incident', from: me, target, grid, type, srId, pinned: !!data.pinned, remarks, forwarded: false },
      };
    }
    case 'alert': {
      const target = cleanTarget(data.target);
      const color  = isCode(ALERT_COLORS, data.color) ? String(data.color) : null;
      if (!color) throw new Error('Choose an alert colour');
      const title   = cleanFree(String(data.title || '').replace(/,/g, ' '));
      const message = cleanFree(data.message);
      if (!title)   throw new Error('Enter a title');
      if (!message) throw new Error('Enter a message');
      checkLength(title, LIMITS.alertTitle, 'Title');
      checkLength(message, LIMITS.alertMessage, 'Message');
      const alertId = cleanId(data.alertId, now);
      return {
        text:   `${me}: ${target} ,${alertId},${color},${title},${message},{%%}`,
        record: { kind: 'alert', from: me, target, alertId, color, title, message },
      };
    }
    case 'message': {
      const target = cleanTarget(data.target);
      const text   = cleanFree(data.text);
      if (!text) throw new Error('Enter a message');
      checkLength(text, LIMITS.message, 'Message');
      const msgId = cleanId(data.msgId, now);
      const relay = String(data.relay || '').trim().toUpperCase();
      if (relay) {
        // JS8CALL relay: "RELAY> TARGET MSG …" is passed on by RELAY to TARGET.
        if (!isCall(relay)) throw new Error(`"${data.relay}" is not a valid relay callsign`);
        if (target.startsWith('@')) throw new Error('Relays carry messages to a callsign, not to a group');
        if (sameCall(relay, target) || sameCall(relay, me)) throw new Error('Choose a relay other than yourself or the recipient');
        return {
          text:   `${relay}> ${target} MSG ,${msgId},${text},{^%}`,
          record: { kind: 'message', from: me, target, msgId, text, rfi: 0, relay },
        };
      }
      return {
        text:   `${target} MSG ,${msgId},${text},{^%}`,
        record: { kind: 'message', from: me, target, msgId, text, rfi: 0 },
      };
    }
    case 'f104':
    case 'f304':
    case 'f305':
    case 'f306':
    case 'f505': {
      const number  = form.slice(1);
      const target  = cleanTarget(data.target);
      // Where an alert applies, or an F!304 (whose form has no place for it), the grid may be left out.
      const optional = form === 'f304' || form === 'f305';
      const grid    = optional && !String(data.grid || '').trim() ? '' : requireGrid(data.grid);
      const answers = String(data.answers || '').toUpperCase();
      if (!FORM_ANSWERS[number].test(answers)) {
        const missing = [...answers].filter(a => a === ' ').length;
        throw new Error(form === 'f104' ? 'Choose the overall condition' : `Answer every question${missing ? ` (${missing} left)` : ''}`);
      }
      // Brackets, # and * have a meaning in these forms.
      const plain = (text, max, what) => {
        const t = cleanFree(text).replace(/\|\||[[\]#*]/g, ' ').replace(/\s+/g, ' ').trim();
        checkLength(t, max, what);
        return t;
      };
      const parts = [];
      const tag = (name, value) => { if (value) parts.push(`${name}[${value}]`); };
      if (form === 'f305') {
        const what = plain(data.title, LIMITS.describe, 'Description');
        if (!what) throw new Error('Describe the event or situation');
        tag('DS', what);
        tag('ST', plain(data.place, LIMITS.place, 'Affected area'));
        tag('GR', grid);
        tag('AI', plain(data.comment, LIMITS.comment, 'Additional information'));
      } else {
        const state = String(data.state || '').trim().toUpperCase();
        if (state && !/^[A-Z]{2}$/.test(state)) throw new Error('Enter the state as two letters, e.g. VA');
        tag('ST', state);
        tag('GR', grid);
        if (form === 'f505' || form === 'f306') tag('CT', plain(data.place, LIMITS.place, 'City or county'));
        parts.push(plain(data.comment, LIMITS.comment, 'Comment'));
      }
      // The browser fixes the time, so that the text confirmed is the text sent.
      const prepared = Math.abs(Number(data.prepared) - now) < 24 * 3600_000 ? Number(data.prepared) : now;
      // As a JS8CALL message it is stored by, and may be ACKed by, the stations it is for.
      const body = [`${target}${data.asMsg === true ? ' MSG' : ''} F!${number} ${answers}`, ...parts, `#${encodeDatecode(prepared)}`].filter(Boolean).join(' ');
      return { text: body, record: { ...parseForm(body, now), from: me } };
    }
    case 'ack': {
      const call = String(data.call || '').toUpperCase();
      const srId = String(data.srId || '').toUpperCase();
      // F! forms have no ID to name, so they get JS8CALL's own "CALL ACK" and the form's number.
      if (!srId && data.form) {
        if (!isCall(call) || !isCode(FORM_ANSWERS, data.form)) throw new Error('Nothing to acknowledge');
        return { text: `${call} ACK F!${data.form}`, record: { kind: 'dack', from: me, target: call, form: String(data.form) } };
      }
      if (!isCall(call) || !/^[A-Z0-9]{2,8}$/.test(srId)) throw new Error('Nothing to acknowledge');
      const target = data.target && String(data.target).startsWith('@') ? cleanTarget(data.target) : call;
      return {
        text:   `${me}: ${target} RRSR ${call},${srId}`,
        record: { kind: 'ack', from: me, target, call, srId },
      };
    }
    case 'ask': {
      // For something received damaged: the same transmission again (JS8CALL's AGN?), or a numbered report (JS8Spotter's E?).
      const call = String(data.call || '').toUpperCase();
      const report = String(data.report || '');
      if (!isCall(call) || sameCall(call, me)) throw new Error('There is no station to ask');
      if (report && !isCode(FORM_ANSWERS, report)) throw new Error('Choose which report to ask for');
      const asked = report ? `E? F!${report}` : 'AGN?';
      return { text: `${call} ${asked}`, record: { kind: 'ask', from: me, target: call, asked } };
    }
    default:
      throw new Error(`Unknown form "${form}"`);
  }
}

// ─── Airtime ──────────────────────────────────────────────────────────────────

// JS8CALL speed value → seconds per frame. Ultra (8) varies between JS8CALL
// versions, so no time is estimated for it.
const SPEED_SECONDS = { 4: 30, 0: 15, 1: 10, 2: 6 };
const SPEED_NAMES   = { 4: 'Slow', 0: 'Normal', 1: 'Fast', 2: 'Turbo', 8: 'Ultra' };

// Characters per data frame, measured on the air: the status report
// ",EM73TU,1,T54,+,,{&%}" (21 characters) took 3 frames and "RRSR N0CALL,T54"
// (15) took 2. Plain words compress better, so prose is slightly overestimated.
const CHARS_PER_FRAME = 9;

/**
 * Estimate how long JS8CALL needs to send `text`: one header frame (sender
 * and recipient) plus the rest of the message, about 9 characters a frame.
 * @returns {{ frames, seconds: number|null, speed, speedName }}
 */
function estimateAirtime(text, speed = 0) {
  const { body } = stripPrefixes(cleanText(text), '');
  const rest = body.replace(/^@?[A-Z0-9/]+>?\s*/i, '');   // the recipient travels in the header frame
  const frames = 1 + Math.ceil(rest.length / CHARS_PER_FRAME);
  const per = SPEED_SECONDS[speed];
  return { frames, seconds: per ? frames * per : null, speed, speedName: SPEED_NAMES[speed] || 'Unknown' };
}

module.exports = {
  STATUS_FIELDS, STATUS_VALUES, SCOPES, INCIDENT_TYPES, ALERT_COLORS, LIMITS, SPEED_SECONDS, SPEED_NAMES,
  timeId, baseCall, sameCall, isCall, isGrid, cleanText, stripPrefixes,
  decodeDatecode, encodeDatecode, decode, encode, cleanRemarks, cleanFree, cleanTarget, estimateAirtime,
};
