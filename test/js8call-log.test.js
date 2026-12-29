'use strict';

const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

const { dataRoot, findDirectedLog, parseLogLine, readDirectedLog } = require('../lib/js8call-log');
const { createRecordStore } = require('../lib/js8stat/store');
const { createJS8Stat }     = require('../lib/js8stat');

const NOW  = Date.UTC(2026, 11, 28, 20, 30);
const line = (time, from, text, snr = '+04') => `${time}\t7.078000\t1600\t${snr}\t${from}: ${text} ♢ `;

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'js8map-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup({ myCall = 'W1AW', file = null } = {}) {
  const sent = [];
  const records = createRecordStore({ file, now: () => NOW, broadcast: p => sent.push(p) });
  const js8stat = createJS8Stat({ broadcast: p => sent.push(p), records, getMyStation: () => ({ callsign: myCall, grid: 'FN31' }), now: () => NOW });
  return { sent, records, js8stat };
}

test('a log line gives time, frequency, SNR, sender and text; other lines are skipped', () => {
  assert.deepEqual(parseLogLine(line('2026-12-28 19:59:12', 'KE8UNW', '@SITREP MSG F!104 100 ST[WV]')), {
    utc: Date.UTC(2026, 11, 28, 19, 59, 12), freq: 7078000, offset: 1600, snr: 4, from: 'KE8UNW', text: '@SITREP MSG F!104 100 ST[WV] ♢' });
  for (const bad of ['', 'garbage', '2026-12-28 19:59:12\t7.078\t1600']) assert.equal(parseLogLine(bad), null);
});

test('the newest log is found, including one of a named JS8CALL instance', async (t) => {
  const root = tmpDir(t);
  assert.equal(await findDirectedLog(root), null);
  assert.equal(await findDirectedLog(path.join(root, 'missing')), null);
  for (const [name, age] of [['JS8Call', 100], ['JS8Call - IC7300', 10], ['Other', 0]]) {
    fs.mkdirSync(path.join(root, name));
    const f = path.join(root, name, 'DIRECTED.TXT');
    fs.writeFileSync(f, '');
    fs.utimesSync(f, new Date(), new Date(Date.now() - age * 1000));
  }
  assert.equal(await findDirectedLog(root), path.join(root, 'JS8Call - IC7300', 'DIRECTED.TXT'));
  assert.equal(dataRoot({ XDG_DATA_HOME: '/d' }, 'linux', '/home/x'), '/d');
});

test('only recent messages are returned, and only the end of a huge log is read', async (t) => {
  const file = path.join(tmpDir(t), 'DIRECTED.TXT');
  const all = ['2023-01-01 00:00:00', '2026-12-28 10:00:00', '2026-12-28 11:00:00'].map(d => line(d, 'K1ABC', '@AMRRON HELLO'));
  fs.writeFileSync(file, all.join('\r\n') + '\r\n');
  assert.equal((await readDirectedLog(file, NOW - 86400_000)).length, 2);
  assert.equal((await readDirectedLog(file, 0, Buffer.byteLength(all[2]) + 10)).length, 1);
  await assert.rejects(readDirectedLog(file + '.missing'));
});

test('catch-up adds reports once, whatever was heard live, and skips our own', () => {
  const { sent, records, js8stat } = setup();
  // Heard live: the record has the time the message began, the log the time it ended
  js8stat.handleHeard({ from: 'KE8UNW', to: '@SITREP', kind: 'directed', complete: true, utc: Date.UTC(2026, 11, 28, 19, 57, 57),
    text: '@SITREP MSG F!104 100 ST[WV] GR[FM19BL] #L1T2 ♢' });
  const entries = [
    line('2026-12-28 19:59:12', 'KE8UNW', '@SITREP MSG F!104 100 ST[WV] GR[FM19BL] #L1T2'),
    line('2026-12-28 12:00:00', 'K1ABC', '@AMRRON ,EM73,1,M00,+,,{&%}'),
    line('2026-12-28 12:05:00', 'K1ABC', 'W1AW MSG CALL ME'),
    line('2026-12-28 12:06:00', 'K1ABC', '@HB HEARTBEAT EM73'),
    line('2026-12-28 12:07:00', 'W1AW', '@AMRRON ,FN31,1,M07,+,,{&%}'),
    line('2026-12-01 12:00:00', 'K1ABC', '@AMRRON ,EM73,1,M01,+,,{&%}'),
  ].map(parseLogLine);
  assert.equal(js8stat.catchUp(entries), 2);
  assert.equal(js8stat.catchUp(entries), 0);
  assert.equal(records.records.size, 3);
  const added = sent.filter(p => p.type === 'CS_RECORD');
  assert.deepEqual(added.map(p => !!p.quiet), [false, true, true]);   // no sounds or pop-ups for old traffic
  assert.equal(added[1].record.log, true);
  assert.ok(js8stat.snapshot().activity['@AMRRON'].K1ABC, 'counts for the group roster');
  assert.deepEqual(js8stat.groupWarnings(), []);
});

test('a message heard live just before midnight and logged after it is one record', () => {
  const { records, js8stat } = setup();
  js8stat.handleHeard({ from: 'K1ABC', to: '@AMRRON', kind: 'directed', complete: true, utc: Date.UTC(2026, 11, 27, 23, 59, 30), text: '@AMRRON ,EM73,1,Y59,+,,{&%} ♢' });
  assert.equal(js8stat.catchUp([parseLogLine(line('2026-12-28 00:00:15', 'K1ABC', '@AMRRON ,EM73,1,Y59,+,,{&%}'))]), 0);
  assert.equal(records.records.size, 1);
});

test('a deleted report is not brought back from the log, even after restarts', (t) => {
  const file = path.join(tmpDir(t), 'js8stat.jsonl');
  const entries = [parseLogLine(line('2026-12-28 12:00:00', 'K1ABC', '@AMRRON ,EM73,1,M00,+,,{&%}'))];
  const a = setup({ file });
  assert.equal(a.js8stat.catchUp(entries), 1);
  a.records.remove([...a.records.records.keys()][0]);
  assert.equal(a.js8stat.catchUp(entries), 0);
  for (let i = 0; i < 2; i++) assert.equal(setup({ file }).js8stat.catchUp(entries), 0);   // the second reads a compacted file
});

test('acknowledgements in the log credit our reports', () => {
  const { records, js8stat } = setup();
  const r = records.add({ kind: 'statrep', from: 'W1AW', target: '@AMRRON', srId: 'M00', status: '1'.repeat(12), source: 'sent', utc: Date.UTC(2026, 11, 28, 12) });
  assert.equal(js8stat.catchUp([parseLogLine(line('2026-12-28 12:03:00', 'K1ABC', '@AMRRON RRSR W1AW,M00'))]), 0);
  assert.deepEqual(r.acks, ['K1ABC']);
});
