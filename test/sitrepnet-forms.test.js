'use strict';

const test   = require('node:test');
const assert = require('node:assert/strict');

const { decode, decodeDatecode } = require('../lib/js8stat/protocol');

const HEARD = Date.UTC(2026, 11, 28, 19, 59);
const dec = (text, extra = {}) => decode(text, { from: 'KE8UNW', myCall: 'W1AW', complete: true, utc: HEARD, ...extra });
const board = () => import('../public/js/cs-board-data.js');

test('F!104 as heard on the air', () => {
  const r = dec('@SITREP MSG F!104 100 ST[WV] GR[FM19BL] #L1T2 *');
  assert.equal(r.kind, 'statrep');
  assert.equal(r.form, '104');
  assert.equal(r.target, '@SITREP');
  assert.equal(r.grid, 'FM19BL');
  assert.equal(r.state, 'WV');
  assert.equal(r.status, '1' + '4'.repeat(11));
  assert.equal(r.prepared, Date.UTC(2026, 11, 28, 19, 56));
  assert.equal(r.remarks, 'WV');
});

test('F!104 with active reports, free text and a checksum', () => {
  const r = dec('KE8UNW: @GHOSTNET @MR05 F!104 3PE ST[MI] GR[EN82AB12] FM[NET CONTROL] LINES DOWN #BAGK {A1B2}');
  assert.equal(r.target, '@GHOSTNET');
  assert.equal(r.grid, 'EN82AB');
  assert.equal(r.status[0], '3');
  assert.deepEqual(r.flags, ['Power stability report active (F!306)', 'Alert report active (F!305)']);
  assert.match(r.remarks, /^MI\|\|Power.*\|\|Alert.*\|\|NET CONTROL\|\|LINES DOWN$/);
});

test('F!505: conditions show their worst answer, the map pin the average', () => {
  const r = dec('@SITREP F!505 33333333333333333333333333323333 ST[FL] GR[EL99HC] CT[VOLUSIA] #CTDK');
  //            map power water med comms travel inet fuel food crime civil weather
  assert.equal(r.status, '111111144214');
  assert.equal(r.place, 'VOLUSIA');
  const bad = dec('@SITREP F!505 XX3333130X1111333333322233333330 GR[EL99]');
  assert.equal(bad.status, '234232444134');
  assert.equal(dec(`@SITREP F!505 ${'X'.repeat(32)} GR[EL99]`).status, '4'.repeat(12));
});

test('garbled or partial forms are not decoded; a whole garbled message stays readable', () => {
  const r = dec('@SITREP F!505 33333333333333*33323333 ST[FL] GR[EL99HC] #CTDK');
  assert.equal(r.kind, 'message');
  assert.equal(dec('@SITREP F!104 100 ST[WV] G', { complete: false }), null);
  assert.equal(dec('@SITREP F!104 100 ST[FL] GR[CFPN').grid, '');       // answers fine, grid lost
});

test('forms sent to another callsign are ignored, to us are kept', () => {
  assert.equal(dec('K9XYZ F!104 100 GR[FM19]'), null);
  assert.equal(dec('W1AW F!104 100 GR[FM19]').target, 'W1AW');
  assert.equal(dec('F!104 100 GR[FM19]').target, '');
});

test('date codes take the year nearest to when they were heard', () => {
  assert.equal(decodeDatecode('L4X3', Date.UTC(2027, 0, 1, 0, 5)), Date.UTC(2026, 11, 31, 23, 58));
  assert.equal(decodeDatecode('AAAA', HEARD), Date.UTC(2027, 0, 1));
  assert.equal(decodeDatecode('F4AA', HEARD), null);   // 31 June
});

// ─── Status board ─────────────────────────────────────────────────────────────

const NOW = HEARD;
const H = 3600_000;
let id = 0;
const rec = (from, status, extra = {}) => ({ id: ++id, kind: 'statrep', from, target: '@SITREP', grid: 'EM73', status, utc: NOW - H, source: 'rf', ...extra });

test('board: each condition from the newest report that knows it; worst stations first', async () => {
  const { boardFor, problemsOf } = await board();
  const rows = boardFor({ now: NOW, records: [
    rec('K1OK', '111111111111'),
    rec('K2MIX', '134444444444', { utc: NOW - 5 * H }),                               // power red earlier
    rec('K2MIX/P', '144444444444', { form: '104', flags: ['ALERT'], utc: NOW - H }),   // overall only, newer
    rec('K3OLD', '211111111111', { utc: NOW - 30 * H }),
    rec('K4SAVED', '311111111111', { source: 'saved' }),
    { ...rec('K5INC', ''), kind: 'incident', type: '7', status: undefined, remarks: 'FIRE||NORTH SIDE' },
    // Repeated today but prepared last week: must not override the newer report
    rec('K6STALE', '344444444444', { utc: NOW - H, prepared: NOW - 160 * H, form: '104', flags: [] }),
    rec('K6STALE', '111111111111', { utc: NOW - 3 * H }),
    rec('UNKNOWN', '144444444444'), rec('UNKNOWN', '144444444444'),
  ] });
  const by = c => rows.find(s => s.call.startsWith(c));
  assert.equal(by('K2MIX').status.join(''), '134444444444');
  assert.deepEqual(problemsOf(by('K2MIX')).map(p => p.text), ['Power', 'ALERT']);
  assert.equal(problemsOf(by('K5INC'))[0].text, 'Attack: FIRE NORTH SIDE');
  assert.equal(by('K6STALE').problem, false);
  assert.equal(by('K3OLD'), undefined);
  assert.equal(by('K4SAVED'), undefined);
  assert.equal(rows.filter(s => s.call === 'UNKNOWN').length, 2);
  assert.deepEqual(rows.slice(0, 2).map(s => s.problem), [true, true]);
  assert.equal(boardFor({ now: NOW, group: '@OTHER', records: [rec('K1OK', '1')] }).length, 0);
});

test('summary: counts, then the stations with problems', async () => {
  const { boardFor, summaryText } = await board();
  const rows = boardFor({ now: NOW, records: [rec('K1OK', '111111111111'), rec('K2BAD', '232111111111')] });
  assert.equal(summaryText(rows, { hours: 24, now: NOW }), [
    'STATUS SUMMARY DEC-28 19:59 UTC, LAST 24 HOURS',
    'STATIONS REPORTING: 2. OVERALL: 1 GREEN, 1 YELLOW, 0 RED, 0 UNKNOWN.',
    'STATIONS WITH PROBLEMS: 1',
    'K2BAD EM73 (DEC-28 18:59): POWER RED, OVERALL YELLOW, WATER YELLOW'].join('\n'));
  assert.match(summaryText([], { hours: 12, now: NOW }), /PROBLEMS: NONE$/);
});

// ─── Sending ──────────────────────────────────────────────────────────────────

const { encode, encodeDatecode } = require('../lib/js8stat/protocol');
const enc = (form, data) => encode(form, { target: '@SITREP', grid: 'fn31pr', ...data }, { myCall: 'W1AW', now: HEARD });

test('date codes: every even minute of a year survives encoding and decoding', () => {
  assert.equal(encodeDatecode(HEARD), 'L1T3');
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 7 * 3600_000 + 2 * 60_000) assert.equal(decodeDatecode(encodeDatecode(t), t), t);
});

test('F!104 and F!505 are sent in the form other stations send, and read back the same', () => {
  const a = enc('f104', { answers: '2E0', state: 'ct', comment: 'See F!304 [now] #1' });
  assert.equal(a.text, '@SITREP F!104 2E0 ST[CT] GR[FN31PR] SEE F!304 NOW 1 #L1T3');
  const b = enc('f505', { answers: '3'.repeat(31) + 'x', place: 'Hartford', prepared: HEARD - 600_000 });
  assert.equal(b.text, `@SITREP F!505 ${'3'.repeat(31)}X GR[FN31PR] CT[HARTFORD] #L1TY`);
  for (const { text, record } of [a, b]) {
    assert.deepEqual(dec(text, { from: 'W1AW', myCall: 'K9XYZ' }), record);
  }
  assert.equal(a.record.comment, 'SEE F!304 NOW 1');
});

test('F!304: every service in its own numbering', () => {
  const st = (a, extra) => dec(`@SITREP F!304 ${a} #L1T2`, extra);
  //                                      map power water med comms travel inet
  assert.equal(st('11111111').status, '111414144444');
  // Cell 4 = no, power 5 = no, gas 5 = unknown: these used to be misread or refused
  const r = st('24331551');
  assert.deepEqual([r.status[1], r.status[2], r.status[4], r.status[6]], ['3', '1', '3', '3']);
  assert.match(r.remarks, /Landline = Limited.*AM\/FM\/TV = No, Nat Gas = Unknown, NOAA = Yes$/);
  assert.equal(st('15111651').status, '141444144444');
  assert.match(st('12111411').remarks, /Cell = Calls only, Power = Backup only/);
  assert.equal(st('11111511').status[0], '2');   // no power is never all green
  assert.equal(st('31111111').status[0], '1');   // no landline can be
  assert.equal(st('11111711').kind, 'message');  // no such answer
  assert.equal(dec('F!301 214111111').status[4], '3');
});

test('F!304 replies are used whoever they were sent to; partial ones are not', () => {
  const r = dec('K9XYZ F!304 11111111 ALL OK #L1T2');
  assert.equal(r.target, '');
  assert.equal(r.from, 'KE8UNW');
  assert.equal(r.comment, 'ALL OK');
  assert.equal(dec('W1AW F!304 11111111 #L1T2').target, 'W1AW');
  assert.equal(dec('@SITREP F!304 11111111 ALL', { complete: false }), null);
});

test('F!306 gives the power condition only', () => {
  const r = dec('@SITREP MSG F!306 87 ST[CT] GR[FN31PR] CT[HARTFORD] LINES DOWN #L1T2');
  assert.equal(r.status, '43' + '4'.repeat(10));
  assert.equal(r.remarks, 'HARTFORD CT||Total power failure||Station battery under 24 h or none||LINES DOWN');
  assert.deepEqual([0, 1, 3, 6, 7].map(a => dec(`@SITREP F!306 ${a}1 #L1T2`).status[1]), ['1', '2', '3', '2', '3']);
  assert.equal(dec('@SITREP MSG F!306 91 #L1T2').kind, 'message');
});

test('F!305 is an alert with an area and a colour from its time frame', () => {
  const r = dec('@SITREP MSG F!305 3B12 DS[ICE STORM] ST[SE REGION] GR[EM73] AI[NET AT 2100 F!104] #L1T2');
  assert.deepEqual([r.kind, r.color, r.title, r.place, r.grid, r.message, r.answers],
    ['alert', '3', 'ICE STORM', 'SE REGION', 'EM73', 'NET AT 2100 F!104', '3B12']);
  assert.deepEqual([0, 1, 2].map(a => dec(`@SITREP F!305 ${a}A10 DS[X] #L1T2`).color), ['1', '1', '2']);
  assert.equal(dec('K9XYZ F!305 3B12 DS[X] #L1T2'), null);
});

test('being asked for a form is a message to us, not a report', () => {
  const r = dec('W1AW E? F!304');
  assert.deepEqual([r.kind, r.request, r.text, r.target], ['message', '304', 'E? F!304', 'W1AW']);
  assert.equal(dec('K9XYZ E? F!304'), null);
});

test('an F! form is acknowledged by its number, which its sender understands', () => {
  const { text } = encode('ack', { target: '@SITREP', call: 'KE8UNW', srId: '', recordId: 5, form: '104' }, { myCall: 'W1AW', now: HEARD });
  assert.equal(text, 'KE8UNW ACK F!104');
  assert.deepEqual(decode(text, { from: 'W1AW', myCall: 'KE8UNW', complete: true }), { kind: 'dack', target: 'KE8UNW', from: 'W1AW', form: '104' });
  assert.equal(decode(text, { from: 'W1AW', myCall: 'K9XYZ', complete: true }), null);
  assert.throws(() => encode('ack', { call: 'KE8UNW' }, { myCall: 'W1AW' }), /Nothing to acknowledge/);
});

test('F!304, F!305 and F!306 are read back as they were sent', () => {
  const texts = {
    f304: [{ answers: '15311241', state: 'CT', comment: 'on generator' },
      '@SITREP F!304 15311241 ST[CT] GR[FN31PR] ON GENERATOR #L1T3'],
    f305: [{ answers: '2C21', title: 'Tropical storm', place: 'East Coast', grid: '', comment: 'Alert, F!104' },
      '@SITREP F!305 2C21 DS[TROPICAL STORM] ST[EAST COAST] AI[ALERT, F!104] #L1T3'],
    f306: [{ answers: '13', state: 'CT', place: 'Hartford', asMsg: true }, '@SITREP MSG F!306 13 ST[CT] GR[FN31PR] CT[HARTFORD] #L1T3'],
  };
  for (const [form, [data, text]] of Object.entries(texts)) {
    const out = enc(form, data);
    assert.equal(out.text, text);
    assert.deepEqual(dec(text, { from: 'W1AW', myCall: 'K9XYZ' }), out.record);
  }
  assert.throws(() => enc('f304', { answers: '1111 11 ' }), /2 left/);
  assert.throws(() => enc('f305', { answers: '0A10' }), /Describe/);
  assert.throws(() => enc('f306', { answers: '1 ' }), /1 left/);
});

test('form choices offered in the browser are exactly the answers the server accepts', async () => {
  const { FORM_QUESTIONS } = await import('../public/js/mcforms.js');
  for (const [form, questions] of Object.entries(FORM_QUESTIONS)) {
    questions.forEach(([, list], i) => {
      const accepted = [...'0123456789ABCDEFGX'].filter(c => {
        const a = questions.map(([, l]) => l[0][0]); a[i] = c;
        return ['statrep', 'alert'].includes(dec(`@SITREP F!${form} ${a.join('')} DS[X] #L1T2`).kind);
      });
      assert.deepEqual(accepted, list.map(([c]) => c), `F!${form} question ${i + 1}`);
    });
  }
});

test('incomplete or invalid forms are refused with a reason', () => {
  assert.throws(() => enc('f104', { answers: '00' }), /overall condition/);
  assert.throws(() => enc('f505', { answers: '3'.repeat(30) + '  ' }), /2 left/);
  assert.throws(() => enc('f104', { answers: '100', state: 'VAA' }), /two letters/);
  assert.throws(() => enc('f104', { answers: '100', grid: 'X' }), /grid/);
  assert.throws(() => enc('f104', { answers: '100', comment: 'A'.repeat(121) }), /limit is 120/);
});
