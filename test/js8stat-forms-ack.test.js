'use strict';

const test   = require('node:test');
const assert = require('node:assert/strict');

const { createJS8Stat, expectsAck } = require('../lib/js8stat');
const { createRecordStore } = require('../lib/js8stat/store');

const T0 = Date.UTC(2026, 11, 29, 1, 0);

test('Send as MSG decides whether an ACK is expected, and which report a plain ACK is for', async () => {
  let t = T0;
  const now = () => t;
  const records = createRecordStore({ now });
  const js8 = createJS8Stat({ broadcast() {}, records, now, isConnected: () => true, sendToJS8: async () => {},
    queryJS8: async () => ({ params: {} }), getMyStation: () => ({ callsign: 'W1AW', grid: 'FN31' }) });
  const send = async data => {
    t += 60_000;
    return (await js8.submit({ action: 'send', form: 'f104', data: { target: '@SITREP', grid: 'FN31', prepared: t, ...data } })).record;
  };
  const heard = text => { t += 10_000; js8.handleHeard({ from: 'K4ABC', text, kind: 'directed', complete: true, utc: t }); };

  const asMsg = await send({ answers: '100', asMsg: true });
  const plain = await send({ answers: '200' });
  heard('W1AW ACK ♢');
  assert.deepEqual([asMsg.acks, plain.acks], [['K4ABC'], []]);
  heard('W1AW ACK F!104 ♢');                       // names the form: the latest one
  assert.deepEqual(plain.acks, ['K4ABC']);

  assert.equal(expectsAck({ form: '104', target: 'K4ABC', asMsg: true }), true);
  assert.equal(expectsAck({ form: '104', target: 'K4ABC' }), false);
  assert.equal(expectsAck({ form: '104', target: '@SITREP', asMsg: true }), false);
});
