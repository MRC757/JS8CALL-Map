'use strict';

// Group messages whose first frame (the sender's callsign) JS8CALL didn't decode.

const test   = require('node:test');
const assert = require('node:assert/strict');

const { createStationStore } = require('../lib/station-store');
const { createRecordStore }  = require('../lib/js8stat/store');
const { createJS8Stat }      = require('../lib/js8stat');

const T0 = Date.UTC(2026, 11, 28, 22, 50, 32);

function setup() {
  let clock = T0;
  const records = createRecordStore({ now: () => clock });
  let cs;
  const store = createStationStore({ now: () => clock, onText: h => cs.handleHeard(h), onFrame: f => cs.handleFrame(f) });
  cs = createJS8Stat({ broadcast: () => {}, records, getMyStation: () => ({ callsign: 'KJ4QEO', grid: 'FM16' }),
    sendToJS8: async () => {}, queryJS8: async () => ({ params: {} }), isConnected: () => true, now: () => clock });
  const frame = (value, BITS, { at, offset = 1893, SPEED = 0 }) => {
    clock = T0 + at * 1000;
    store.processMessage({ type: 'RX.ACTIVITY', value, params: { BITS, SPEED, DIAL: 7078000, OFFSET: offset, SNR: -19, UTC: clock, _ID: -1 } });
  };
  return { cs, records, store, frame, feed: () => cs.snapshot().feed.map(f => `${f.from}: ${f.text}`) };
}
const sendReport = async cs => (await cs.submit({ action: 'send', form: 'statrep', data: { target: '@SITREP', grid: 'FM16RS',
  scope: '1', srId: 'V29', remarks: 'TEST', status: Object.fromEntries(['map', 'power', 'water', 'medical', 'comms', 'travel',
    'internet', 'fuel', 'food', 'crime', 'civil', 'weather'].map(k => [k, '1'])) } })).record;

test('an RRSR without its callsign frame still acknowledges our report (as heard on 2026-12-28)', async () => {
  const { cs, records, store, frame, feed } = setup();
  const { id } = await sendReport(cs);
  frame('@SITREP  ', 0, { at: 100 });
  frame('RRSR KJ4QE', 0, { at: 115, offset: 1894 });
  frame('RRSR KJ4QE', 0, { at: 116 });          // decoded twice
  assert.deepEqual(records.records.get(id).acks, [], 'not before the last frame');
  frame('O,V29', 2, { at: 130 });
  assert.deepEqual(records.records.get(id).acks, ['UNKNOWN']);
  assert.ok(feed().includes('UNKNOWN: @SITREP RRSR KJ4QEO,V29'));
  assert.equal(store.stations.has('UNKNOWN'), false, 'not listed as a station');
});

test('a message with a frame missing, or on another offset, is not pieced together', async () => {
  const { cs, records, frame, feed } = setup();
  const { id } = await sendReport(cs);
  frame('@SITREP  ', 0, { at: 100 });
  frame('O,V29', 2, { at: 130 });               // middle frame missed
  frame('@SITREP  ', 0, { at: 200 });
  frame('RRSR KJ4QE', 0, { at: 215, offset: 1500 });
  frame('O,V29', 2, { at: 230, offset: 1500 });
  assert.deepEqual(records.records.get(id).acks, []);
  assert.deepEqual(feed(), []);
});

test('the sender is kept when another station transmits a few Hz away (as heard on 2026-12-28)', async () => {
  const { cs, records, store, frame, feed } = setup();
  const { id } = await sendReport(cs);
  frame('KF0ENS: ', 1, { at: 100, offset: 1502 });
  frame('KD4EFM: KF4CCG HEARTBEAT SNR -01 ', 3, { at: 100.1, offset: 1496 });
  frame('@SITREP  ', 0, { at: 115, offset: 1502 });
  frame('RRSR KJ4QE', 0, { at: 130, offset: 1501 });
  frame('O,V29', 2, { at: 145, offset: 1501 });
  assert.deepEqual(records.records.get(id).acks, ['KF0ENS']);
  // JS8CALL reporting it whole as well changes nothing
  store.processMessage({ type: 'RX.DIRECTED', value: '@SITREP  RRSR KJ4QEO,V29 \u2662',
    params: { FROM: 'KF0ENS', TO: '@SITREP', TEXT: '@SITREP  RRSR KJ4QEO,V29 \u2662', UTC: T0 + 145_500, SNR: -12, OFFSET: 1501 } });
  assert.deepEqual(records.records.get(id).acks, ['KF0ENS']);
  assert.equal(feed().filter(l => /RRSR/.test(l)).length, 1, feed().join(' | '));
});

test('two group messages 5 Hz apart are kept separate', () => {
  const { frame, feed } = setup();
  frame('K1ABC: ', 1, { at: 100, offset: 1500 });
  frame('K4XYZ: ', 1, { at: 100.1, offset: 1505 });
  frame('@AAA ', 0, { at: 115, offset: 1500 });
  frame('@BBB ', 0, { at: 115.1, offset: 1505 });
  frame('ONE', 2, { at: 130, offset: 1501 });
  frame('TWO', 2, { at: 130.1, offset: 1506 });
  assert.deepEqual(feed().filter(l => l.includes('@')).sort(), ['K1ABC: @AAA ONE', 'K4XYZ: @BBB TWO']);
});

test('band chatter and messages to a callsign are left alone', () => {
  const { frame, feed, records, store } = setup();
  frame('@ALLCALL CQ CQ CQ ', 2, { at: 100 });
  frame('KD4EFM: KF4CCG INFO ', 1, { at: 200 });
  frame('@SITREP IS BUSY', 2, { at: 215 });
  frame('FT-710, 7', 0, { at: 300 });
  frame('10 CONSOLE, EL98A', 0, { at: 315 });
  frame('EM24 PICKUP', 2, { at: 330 });
  assert.ok(!feed().some(l => l.startsWith('UNKNOWN')), feed().join(' | '));
  assert.equal(records.records.size, 0);
  assert.deepEqual([...store.stations.keys()], ['KD4EFM'], 'pieces of text are not stations');
});
