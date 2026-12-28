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

test('messages heard with their callsign, and band chatter, are left alone', () => {
  const { frame, feed, records } = setup();
  frame('KR4QMP: ', 1, { at: 100 });
  frame('@SITREP  ', 0, { at: 115 });
  frame('MSG HELLO', 2, { at: 130 });
  frame('@ALLCALL CQ CQ CQ ', 2, { at: 200 });
  assert.ok(!feed().some(l => l.startsWith('UNKNOWN')), feed().join());
  assert.equal(records.records.size, 0);
});
