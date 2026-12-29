'use strict';

// Browser test for the JS8Stat view: the real server + a fake JS8CALL +
// headless Chrome/Edge. Run with:  npm run test:browser
// Set SCREENSHOT_DIR to save a screenshot of the JS8Stat view.

const test      = require('node:test');
const assert    = require('node:assert/strict');
const fs        = require('fs');
const os        = require('os');
const path      = require('path');
const { spawn } = require('child_process');

const { encodeDatecode }                  = require('../../lib/js8stat/protocol');
const { startFakeJS8, freePort }          = require('../helpers/fake-js8');
const { findBrowser, launchPage, sleep }  = require('../helpers/browser');

const ROOT    = path.join(__dirname, '..', '..');
const BROWSER = findBrowser();

test('JS8Stat view in a real browser', {
  skip:    !BROWSER && 'no Chrome/Chromium/Edge found (set CHROME_PATH)',
  timeout: 5 * 60_000,
}, async (t) => {
  const js8 = await startFakeJS8({ replies: {
    'STATION.GET_CALLSIGN': id => ({ type: 'STATION.CALLSIGN', value: 'W1AW', params: { _ID: id } }),
    'STATION.GET_GRID':     id => ({ type: 'STATION.GRID', value: 'FN31PR', params: { _ID: id } }),
    'RX.GET_CALL_ACTIVITY': id => ({ type: 'RX.CALL_ACTIVITY', params: { _ID: id } }),
    'RX.GET_BAND_ACTIVITY': id => ({ type: 'RX.BAND_ACTIVITY', params: { _ID: id } }),
    'RIG.GET_FREQ':         id => ({ type: 'RIG.FREQ', params: { _ID: id, DIAL: 7078000 } }),
    'MODE.GET_SPEED':       id => ({ type: 'MODE.SPEED', params: { _ID: id, SPEED: 0 } }),
  } });
  t.after(() => js8.close());

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'js8map-csb-'));
  t.after(async () => { await sleep(300); try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* temp */ } });

  const iniDir = process.platform === 'win32' ? path.join(dataDir, 'JS8Call') : dataDir;
  fs.mkdirSync(iniDir, { recursive: true });
  fs.writeFileSync(path.join(iniDir, 'JS8Call.ini'), '[Configuration]\nMyGroups=@@AMRRON, @@TACDA\n');

  const webPort = await freePort();
  const server  = spawn(process.execPath,
    ['server.js', '--no-open', '--port', String(webPort), '--js8-port', String(js8.port), '--poll-seconds', '2', '--data-dir', dataDir],
    // JS8CALL's settings file (its groups) comes from the test, not from this PC
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, LOCALAPPDATA: dataDir, XDG_CONFIG_HOME: dataDir, JS8MAP_JS8_LOG: 'off' } });
  t.after(() => { server.kill(); });

  const page = await launchPage(BROWSER);
  t.after(() => page.close());
  const ev = expr => page.eval(expr);
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const menu  = async (label, item) => {
    await ev(`[...document.querySelectorAll('.cs-menu-btn')].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
    await click(item);
  };

  await page.navigate(`http://localhost:${webPort}/`);
  await page.waitFor(`js8map.state.myStation.callsign === 'W1AW' && js8map.js8stat.connected`, 20_000);

  const at = Date.now() - 3000;
  const directed = (from, to, text, extra = {}) => js8.emit({ type: 'RX.DIRECTED', value: text,
    params: { FROM: from, TO: to, TEXT: text, UTC: at, DIAL: 7078000, OFFSET: 1500, SNR: -9, ...extra } });
  directed('KN4CRD', '@AMRRON', '@AMRRON ,EM73TU,3,M05,333211111141,BRIDGE OUT||ROAD CLOSED,{&%} ♢');
  directed('K4ABC',  '@AMRRON', '@AMRRON ,EM74,6,M06,1,TREE DOWN ON HWY 9,{##} ♢', { SNR: -20 });
  directed('VE3AAA', '@AMRRON', '@AMRRON ,M07,3,TORNADO WARNING,TAKE SHELTER NOW,{%%} ♢', { SNR: 2 });
  directed('N4XYZ',  '@AMRRON', '@AMRRON MSG ,M08,NET TONIGHT AT 2100,{^%} ♢');

  await t.test('the JS8Stat view is off until switched on', async () => {
    await page.waitFor(`js8map.js8stat.records.size === 4`);
    assert.equal(await ev(`document.getElementById('cs-menubar').hidden`), true);
    await click('#btn-js8stat');
    assert.equal(await ev(`document.getElementById('cs-menubar').hidden`), false);
    assert.equal(await ev(`document.getElementById('btn-js8stat').getAttribute('aria-pressed')`), 'true');
    assert.equal(await ev(`getComputedStyle(document.getElementById('cs-menubar')).backgroundColor`), 'rgb(48, 80, 204)');
  });

  await t.test('StatRep table: one row per report, colour-coded conditions', async () => {
    await page.waitFor(`document.querySelectorAll('#cs-statrep-table tbody tr[data-id]').length === 2`);
    const row = await ev(`(() => { const tr = [...document.querySelectorAll('#cs-statrep-table tbody tr')]
        .find(r => r.textContent.includes('KN4CRD'));
      return { cells: tr.children.length, st: [...tr.querySelectorAll('td.cs-st')].map(td => td.className.replace('cs-st ', '')),
               remarks: tr.querySelector('.cs-remarks').textContent, scope: tr.children[7].textContent }; })()`);
    assert.equal(row.cells, 22);   // 12 conditions + Ack column
    assert.deepEqual(row.st, ['cs-st-3', 'cs-st-3', 'cs-st-3', 'cs-st-2', 'cs-st-1', 'cs-st-1', 'cs-st-1', 'cs-st-1',
                              'cs-st-1', 'cs-st-1', 'cs-st-4', 'cs-st-1']);
    assert.equal(row.remarks, 'BRIDGE OUT  ROAD CLOSED');
    assert.equal(row.scope, 'County');
    assert.equal(await ev(`document.getElementById('cs-statrep-count').textContent`), '2 reports');
    assert.equal(await ev(`getComputedStyle(document.querySelector('#cs-statrep-table th')).backgroundColor`), 'rgb(240, 120, 0)');
  });

  await t.test('pins: status dot with scope halo, and an incident marker', async () => {
    assert.equal(await ev(`document.querySelectorAll('.leaflet-statrep-pane path.cs-statrep-dot').length`), 1);
    assert.equal(await ev(`document.querySelectorAll('.leaflet-statrep-pane .cs-incident-icon').length`), 1);
    assert.equal(await ev(`document.querySelector('path.cs-statrep-dot').getAttribute('fill')`), '#CC2020');
    // A station heard without a grid takes the one from its report, so it gets a station pin too
    await page.waitFor(`document.querySelector('.station-item[data-callsign="KN4CRD"] .station-grid')?.textContent === 'EM73TU'`);
  });

  await t.test('stations sending formatted messages get a ring; plain traffic does not', async () => {
    const ringed = cs => `document.querySelector('.station-marker[title="${cs}"]')?.classList.contains('js8stat-sender')`;
    await page.waitFor(ringed('KN4CRD'));
    directed('KE8UNW', '@SITREP', '@SITREP GRID FM19 ♢');
    directed('K9CHT', '@SITREP', '@SITREP GRID EN52 ♢');
    await page.waitFor(`${ringed('KE8UNW')} === false && ${ringed('K9CHT')} === false`);
    // Injected in the browser so the record counts checked elsewhere stay the same
    const inject = (id, from, text) => ev(`js8map.handleServerMsg(${JSON.stringify({ type: 'CS_RECORD',
      record: { id, kind: 'message', from, target: '@SITREP', msgId: '', text, utc: at, source: 'rf' } })})`);
    await inject(9001, 'K9CHT', 'GOOD MORNING ALL STATIONS');
    await inject(9002, 'KE8UNW', 'F!104 100 ST[WV]');
    assert.equal(await ev(ringed('KE8UNW')), true);
    assert.equal(await ev(ringed('K9CHT')), false);
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'rings.png'));
    for (const id of [9001, 9002]) await ev(`js8map.handleServerMsg({ type: 'CS_REMOVE', id: ${id} })`);
    assert.equal(await ev(ringed('KE8UNW')), false);
  });

  await t.test('the ring stays as long as the report is kept, also without a station pin', async () => {
    const server  = msg => ev(`js8map.handleServerMsg(${JSON.stringify(msg)})`);
    const ringed  = cs => `document.querySelector('.station-marker[title="${cs}"]')?.classList.contains('js8stat-sender')`;
    const rings   = `document.querySelectorAll('.leaflet-statrep-pane path.cs-sender-ring').length`;
    const station = (callsign, grid) => server({ type: 'STATION_UPDATE', station: { callsign, grid, snr: -9, lastHeard: Date.now() } });
    const old = Date.now() - 5 * 3600_000;   // long after a station expires
    const record = (id, from, fields) => server({ type: 'CS_RECORD', quiet: true, record: { id, from, target: '@SITREP', utc: old, source: 'rf', acks: [], ...fields } });
    const form = { kind: 'statrep', form: '104', answers: '100', scope: '', srId: '', status: '144444444444', remarks: '' };

    await station('K5LATE', 'EM23');
    await station('K5TAIL', 'EM40');
    await station('K5CHAT', 'EM52');
    await record(9101, 'K5LATE', { ...form, grid: 'EM23GQ' });
    await record(9102, 'K5TAIL', { ...form, form: '', partial: true, status: '4'.repeat(12), grid: 'EM40UP', remarks: 'Start of the form not received. Rest: [LA]' });
    await record(9103, 'K5CHAT', { kind: 'message', msgId: '', text: 'NEED WATER AND FUEL #HELP' });
    assert.equal(await ev(ringed('K5LATE')), true);
    assert.equal(await ev(ringed('K5TAIL')), true);
    assert.equal(await ev(ringed('K5CHAT')), false);
    await page.waitFor(`[...document.querySelectorAll('#cs-statrep-table tbody tr')].some(r => r.children[3].textContent === 'K5TAIL' && r.children[5].textContent === 'F!?')`);
    assert.equal(await ev(`[...document.querySelectorAll('#cs-statrep-table tbody tr')].find(r => r.children[3].textContent === 'K5TAIL').querySelectorAll('.cs-st-4').length`), 12, 'every condition is unknown');
    await ev(`[...document.querySelectorAll('#cs-statrep-table tbody tr')].find(r => r.children[3].textContent === 'K5TAIL').lastElementChild.click()`);
    assert.match(await page.waitFor(`document.querySelector('.cs-dialog .cs-partial')?.textContent`), /start of this form was lost/);
    assert.equal(await ev(`!!document.querySelector('.cs-dialog .cs-btn[data-id="ack"]')`), false, 'there is nothing to acknowledge by');
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'partial.png'));
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    await sleep(100);
    assert.equal(await ev(rings), 0, 'stations on the map have the ring on their own pin');

    await record(9104, 'K5AWAY', { ...form, grid: 'FM19BL' });   // not among the stations heard
    await page.waitFor(`${rings} === 1`);
    assert.equal(await ev(`getComputedStyle(document.querySelector('path.cs-sender-ring')).stroke`), 'rgb(230, 0, 126)');
    if (process.env.SCREENSHOT_DIR) { await ev(`void js8map.map.setView([36, -88], 5, { animate: false })`); await sleep(500); await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'rings-kept.png')); }
    await station('K5AWAY', 'FM19');                             // heard again: the ring moves to its pin
    await page.waitFor(`${rings} === 0 && ${ringed('K5AWAY')}`);
    await server({ type: 'STATION_EXPIRED', callsign: 'K5AWAY' });
    await page.waitFor(`${rings} === 1`);

    for (const id of [9101, 9102, 9103, 9104]) await server({ type: 'CS_REMOVE', id });
    for (const callsign of ['K5LATE', 'K5TAIL', 'K5CHAT']) await server({ type: 'STATION_EXPIRED', callsign });
    await page.waitFor(`${rings} === 0`);
  });

  await t.test('a message window finds its sender on the map', async () => {
    const inject = (id, from, text) => ev(`js8map.handleServerMsg(${JSON.stringify({ type: 'CS_RECORD',
      record: { id, kind: 'message', from, target: '@SITREP', msgId: '', text, utc: at, source: 'rf' } })})`);
    const open = async cs => {
      await page.waitFor(`document.querySelector('#cs-message-table tbody')?.textContent.includes('${cs}')`);
      await ev(`[...document.querySelectorAll('#cs-message-table tbody tr[data-id]')].find(r => r.children[3].textContent === '${cs}').querySelector('.cs-msg').click()`);
      await page.waitFor(`document.querySelector('.cs-btn[data-id="locate"]')`);
    };
    await inject(9003, 'K5GONE', 'F!104 100 ST[WV] GR[FM19BL] #L1T2');   // not among the stations heard
    await open('K5GONE');
    await click('.cs-btn[data-id="locate"]');
    await page.waitFor(`document.querySelector('.leaflet-popup .cs-found')?.textContent === 'K5GONEFM19BL'`);
    await sleep(600);
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'locate.png'));
    await inject(9004, 'K5WHERE', 'GOOD MORNING ALL STATIONS');
    await open('K5WHERE');
    assert.equal(await ev(`document.querySelector('.cs-btn[data-id="locate"]').disabled`), true);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    for (const id of [9003, 9004]) await ev(`js8map.handleServerMsg({ type: 'CS_REMOVE', id: ${id} })`);
  });

  await t.test('detail window shows all twelve conditions', async () => {
    await ev(`[...document.querySelectorAll('#cs-statrep-table tbody tr')].find(r => r.textContent.includes('KN4CRD')).children[1].click()`);
    await page.waitFor(`document.querySelector('.cs-dialog')`);
    assert.equal(await ev(`document.querySelectorAll('.cs-dialog .cs-tile').length`), 12);
    assert.match(await ev(`document.querySelector('.cs-dialog-title').textContent`), /Status Report — KN4CRD/);
    assert.match(await ev(`document.querySelector('.cs-remarks-box').innerHTML`), /BRIDGE OUT<br>ROAD CLOSED/);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    assert.equal(await ev(`document.querySelector('.cs-dialog')`), null);
  });

  await t.test('alert pops up; messages and live feed fill in', async () => {
    assert.equal(await ev(`document.getElementById('cs-alert').classList.contains('hidden')`), false);
    assert.equal(await ev(`document.querySelector('.cs-alert-title').textContent`), 'TORNADO WARNING');
    await click('#cs-alert [data-act="close"]');
    assert.equal(await ev(`document.getElementById('cs-alert').classList.contains('hidden')`), true);

    assert.match(await ev(`document.querySelector('#cs-message-table tbody tr[data-id]').textContent`), /NET TONIGHT AT 2100/);
    const feed = await ev(`document.getElementById('cs-feed').textContent`);
    assert.match(feed, /\t7\.078\t1500\t-09\tKN4CRD: @AMRRON ,EM73TU/);
  });

  await t.test('group filter hides other groups', async () => {
    directed('K1OTH', '@OTHER', '@OTHER ,FN42,1,M09,+,,{&%} ♢');
    await page.waitFor(`js8map.js8stat.records.size === 5`);
    await page.waitFor(`document.querySelectorAll('#cs-statrep-table tbody tr[data-id]').length === 3`);
    await ev(`(() => { const s = js8map.js8statSettings; s.groups = 'AMRRON'; })()`);
    await menu('Filter', '[data-setting="hideGreen"]');   // any settings change re-renders
    await menu('Filter', '[data-setting="hideGreen"]');
    await page.waitFor(`document.querySelectorAll('#cs-statrep-table tbody tr[data-id]').length === 2`);
    await ev(`js8map.js8statSettings.groups = ''`);
  });

  await t.test('transmitting is off until the operator switches it on', async () => {
    assert.equal(await ev(`document.getElementById('cs-tx-state').textContent`), 'TX OFF');
    await menu('Transmit', '[data-action="message"]');
    await page.waitFor(`document.querySelector('.cs-dialog')`);
    assert.equal(await ev(`document.querySelector('.cs-btn[data-id="tx"]').disabled`), true);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);

    await menu('Transmit', '[data-setting="txEnabled"]');
    await page.waitFor(`document.getElementById('cs-tx-state').textContent === 'TX READY'`);
    await ev(`document.dispatchEvent(new MouseEvent('click', { bubbles: true }))`);   // close the menu
  });

  await t.test('the operator is asked before anything is transmitted', async () => {
    await menu('Transmit', '[data-action="message"]');
    await page.waitFor(`document.querySelector('.cs-dialog textarea[name="text"]')`);
    await ev(`(() => { const d = document.querySelector('.cs-dialog');
      d.querySelector('[name="target"]').value = '@AMRRON';
      d.querySelector('[name="text"]').value = 'Checking in from the valley'; })()`);
    await click('.cs-btn[data-id="tx"]');
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 2`);
    const shown = await ev(`document.querySelector('.cs-confirm-text').textContent`);
    assert.match(shown, /^@AMRRON MSG ,[A-Y]\d\d,CHECKING IN FROM THE VALLEY,\{\^%\}$/);

    // Cancel: nothing is sent and the form stays open
    await ev(`[...document.querySelectorAll('.cs-dialog')].at(-1).querySelector('.cs-btn-gray').click()`);
    await sleep(300);
    assert.equal(js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').length, 0);
    assert.equal(await ev(`document.querySelectorAll('.cs-dialog').length`), 1);

    // Confirm: JS8CALL receives exactly the text that was shown
    await click('.cs-btn[data-id="tx"]');
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 2`);
    await click('.cs-btn[data-id="yes"]');
    for (let i = 0; i < 50 && !js8.sent.some(q => q.type === 'TX.SEND_MESSAGE'); i++) await sleep(100);
    const tx = js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE');
    assert.equal(tx.length, 1);
    assert.equal(tx[0].value, shown);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
    await page.waitFor(`[...document.querySelectorAll('#cs-message-table tbody tr')].some(r => r.textContent.includes('CHECKING IN')
                        && r.querySelector('.cs-src-sent'))`);
  });

  await t.test('StatRep form: Map Pin follows the worst condition; All Green', async () => {
    await menu('Transmit', '[data-action="statrep"]');
    await page.waitFor(`document.querySelector('.cs-status-grid')`);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="grid"]').value`), 'FN31PR');
    await click('.cs-dialog [data-act="all-green"]');
    await ev(`(() => { const s = document.querySelector('[data-field="water"]'); s.value = '3'; s.dispatchEvent(new Event('change')); })()`);
    assert.equal(await ev(`document.querySelector('[data-field="map"]').value`), '3');
    assert.equal(await ev(`getComputedStyle(document.querySelector('[data-field="water"]')).backgroundColor`), 'rgb(220, 53, 69)');
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  });

  await t.test('a saved draft can be reopened, edited and sent as the same report', async () => {
    const rowsFor = id => `[...document.querySelectorAll('#cs-statrep-table tbody tr')].filter(r => r.children[5]?.textContent === '${id}')`;

    // Draft: all green, a two-line remark, Save Only
    await menu('Transmit', '[data-action="statrep"]');
    await page.waitFor(`document.querySelector('.cs-status-grid')`);
    const srId = await ev(`document.querySelector('.cs-dialog [name="srId"]').value`);
    await ev(`(() => { const d = document.querySelector('.cs-dialog');
      d.querySelector('[name="target"]').value = '@AMRRON';
      d.querySelector('[name="remarks"]').value = 'Line one\\nLine two'; })()`);
    await click('.cs-dialog [data-act="all-green"]');
    await ev(`[...document.querySelectorAll('.cs-dialog .cs-btn')].find(b => b.textContent === 'Save Only').click()`);
    await page.waitFor(`${rowsFor(srId)}.length === 1 && ${rowsFor(srId)}[0].querySelector('.cs-src-saved')`);
    assert.equal(js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').length, 1, 'saving does not transmit');

    // Reopen it from its detail window: every field comes back, with the same ID
    await ev(`${rowsFor(srId)}[0].children[1].click()`);
    await page.waitFor(`document.querySelector('.cs-btn[data-id="edit"]')`);
    await click('.cs-btn[data-id="edit"]');
    await page.waitFor(`document.querySelector('.cs-status-grid')`);
    assert.equal(await ev(`document.querySelector('.cs-dialog-title').textContent`), `Status Report — draft ${srId}`);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="srId"]').value`), srId);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="target"]').value`), '@AMRRON');
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="remarks"]').value`), 'LINE ONE\nLINE TWO');
    assert.equal(await ev(`document.querySelector('[data-field="power"]').value`), '1');

    // Edit one condition and transmit (after the 5 s gap since the last transmission)
    await ev(`(() => { const s = document.querySelector('[data-field="power"]'); s.value = '2'; s.dispatchEvent(new Event('change')); })()`);
    await sleep(5200);
    await click('.cs-btn[data-id="tx"]');
    await page.waitFor(`document.querySelector('.cs-confirm-text')`);
    const shown = await ev(`document.querySelector('.cs-confirm-text').textContent`);
    assert.equal(shown, `W1AW: @AMRRON ,FN31PR,1,${srId},221111111111,LINE ONE||LINE TWO,{&%}`);
    await click('.cs-btn[data-id="yes"]');
    for (let i = 0; i < 50 && js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').length < 2; i++) await sleep(100);
    assert.equal(js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').at(-1).value, shown);

    // One row remains, now marked as sent
    await page.waitFor(`${rowsFor(srId)}.length === 1 && ${rowsFor(srId)}[0].querySelector('.cs-src-sent')`);
    assert.equal(await ev(`[...js8map.js8stat.records.values()].filter(r => r.srId === '${srId}').length`), 1);
    // A sent report has no Edit / Send
    await ev(`${rowsFor(srId)}[0].children[1].click()`);
    await page.waitFor(`document.querySelector('.cs-dialog')`);
    assert.equal(await ev(`document.querySelector('.cs-btn[data-id="edit"]')`), null);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  });

  await t.test('the To field drops down recent targets, JS8CALL groups and stations heard', {
    skip: process.platform === 'darwin' && 'JS8CALL settings folder cannot be redirected' }, async () => {
    const input = `document.querySelector('.cs-dialog [name="target"]')`;
    const calls = `[...document.querySelectorAll('.cs-combo-list:not([hidden]) [role="option"]')].map(o => o.dataset.call)`;
    const key = k => ev(`${input}.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`);
    await menu('Transmit', '[data-action="statrep"]');
    await page.waitFor(input);
    assert.deepEqual(await ev(calls), [], 'closed until asked for');
    await ev(`${input}.value = '@AMRRON'`);
    await click('.cs-dialog .cs-combo-btn');
    await page.waitFor(`${calls}.includes('@TACDA')`);      // only in JS8CALL's settings; not filtered by the filled-in value
    const all = await ev(calls);
    assert.equal(all[0], '@AMRRON', 'recently used first');
    assert.ok(all.includes('KN4CRD'), 'stations heard');
    assert.ok(!all.includes('W1AW'), 'not ourselves');
    assert.equal(new Set(all).size, all.length, 'nothing listed twice');
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'target.png'));

    await key('Escape');
    assert.deepEqual(await ev(calls), []);
    assert.ok(await ev(`!!${input}`), 'Escape closes the list, not the form');

    await ev(`(() => { const i = ${input}; i.value = 'tac'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.deepEqual(await ev(calls), ['@TACDA'], 'typing narrows the list');
    await key('ArrowDown');
    await key('Enter');
    assert.equal(await ev(`${input}.value`), '@TACDA');
    assert.deepEqual(await ev(calls), []);

    await ev(`${input}.click()`);
    await ev(`document.querySelector('.cs-combo-list [data-call="KN4CRD"]').click()`);
    assert.equal(await ev(`${input}.value`), 'KN4CRD');
    await key('Escape');
    assert.equal(await ev(`!!${input}`), false, 'with the list closed, Escape closes the form');
  });

  // ─── Getting traffic through: delivery, airtime, relays, roster, clock, groups ───

  const txCount = () => js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').length;
  const waitTx = async n => { for (let i = 0; i < 80 && txCount() < n; i++) await sleep(100); assert.equal(txCount(), n); };
  const escape = () => ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  const lastDialog = `[...document.querySelectorAll('.cs-dialog')].at(-1)`;

  await t.test('a sent report waits for an acknowledgement, then shows who acked', async () => {
    const row = await ev(`(() => { const r = [...js8map.js8stat.records.values()].find(x => x.kind === 'statrep' && x.source === 'sent');
      return { id: r.id, srId: r.srId }; })()`);
    const cell = `document.querySelector('#cs-statrep-table tr[data-id="${row.id}"] td.cs-dlv')`;
    await page.waitFor(`${cell}?.classList.contains('cs-dlv-waiting')`);
    directed('K4ABC', '@AMRRON', `@AMRRON RRSR W1AW,${row.srId}`);
    await page.waitFor(`${cell}?.classList.contains('cs-dlv-acked')`);
    assert.equal(await ev(`${cell}.textContent`), '✓1');
    assert.match(await ev(`${cell}.title`), /Acknowledged by K4ABC/);
  });

  await t.test('reports sent by an older version (no ackExpected field) still show their acks', async () => {
    await ev(`js8map.handleServerMsg({ type: 'CS_RECORD', record: { id: 9001, kind: 'statrep', from: 'W1AW', target: '@AMRRON',
      grid: 'FN31PR', scope: '1', srId: 'T54', status: '111111111111', remarks: '', utc: Date.now() - 3600_000,
      freq: 7110000, source: 'sent', key: 'legacy', acks: ['K1ABC'] } })`);
    const cell = `document.querySelector('#cs-statrep-table tr[data-id="9001"] td.cs-dlv')`;
    await page.waitFor(`${cell}?.classList.contains('cs-dlv-acked')`);
    assert.equal(await ev(`${cell}.textContent`), '✓1');
    await ev(`js8map.handleServerMsg({ type: 'CS_REMOVE', id: 9001 })`);
  });

  await t.test('a group message shows who ACKed it, and is not marked as waiting before that', async () => {
    const rec = { id: 9003, kind: 'message', from: 'W1AW', target: '@SITREP', msgId: 'V00', text: 'RCVD', utc: Date.now() - 3600_000,
      freq: 7078000, source: 'sent', ackExpected: false, acks: [] };
    const cell = `document.querySelector('#cs-message-table tr[data-id="9003"] td.cs-dlv')`;
    await ev(`js8map.handleServerMsg(${JSON.stringify({ type: 'CS_RECORD', record: rec })})`);
    await page.waitFor(cell);
    assert.equal(await ev(`${cell}.textContent`), '');
    await ev(`js8map.handleServerMsg(${JSON.stringify({ type: 'CS_UPDATE', record: { ...rec, acks: ['KE8SNO', 'KE8UNW'] } })})`);
    await page.waitFor(`${cell}?.textContent === '✓2'`);
    await ev(`js8map.handleServerMsg({ type: 'CS_REMOVE', id: 9003 })`);
  });

  await t.test('resend shows the same text and airtime, asks, then sends it unchanged', async () => {
    const rec = await ev(`(() => { const r = [...js8map.js8stat.records.values()].find(x => x.kind === 'statrep' && x.source === 'sent');
      return { id: r.id, wire: r.wire }; })()`);
    await ev(`document.querySelector('#cs-statrep-table tr[data-id="${rec.id}"]').children[1].click()`);
    await page.waitFor(`document.querySelector('.cs-btn[data-id="resend"]')`);
    assert.match(await ev(`document.querySelector('.cs-dialog .cs-acks').textContent`), /Sent .* UTC\. Acknowledged by: K4ABC/);
    await sleep(5200);   // transmissions are at least 5 s apart
    await click('.cs-btn[data-id="resend"]');
    await page.waitFor(`document.querySelector('.cs-confirm-text')`);
    assert.equal(await ev(`${lastDialog}.querySelector('.cs-dialog-title').textContent`), 'Resend?');
    assert.equal(await ev(`document.querySelector('.cs-confirm-text').textContent`), rec.wire);
    assert.match(await ev(`${lastDialog}.querySelector('.cs-airtime').textContent`), /^About \d+ frames · about .* at Normal speed \(JS8CALL's current speed\)/);
    const before = txCount();
    await click('.cs-btn[data-id="yes"]');
    await waitTx(before + 1);
    assert.equal(js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').at(-1).value, rec.wire);
    await page.waitFor(`js8map.js8stat.records.get(${rec.id}).resends === 1`);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
  });

  await t.test('forms show live airtime for the exact text', async () => {
    await menu('Transmit', '[data-action="message"]');
    await page.waitFor(`document.querySelector('.cs-dialog .cs-airtime')`);
    await ev(`(() => { const d = document.querySelector('.cs-dialog');
      d.querySelector('[name="target"]').value = '@AMRRON';
      const t = d.querySelector('[name="text"]'); t.value = 'Short'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.waitFor(`/^About 4 frames · about 1 min at Normal speed/.test(document.querySelector('.cs-dialog .cs-airtime').textContent)`);
    await ev(`(() => { const t = document.querySelector('.cs-dialog [name="text"]'); t.value = 'X'.repeat(400);
      t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.waitFor(`document.querySelector('.cs-dialog .cs-airtime').classList.contains('cs-airtime-long')`);
    assert.match(await ev(`document.querySelector('.cs-dialog .cs-airtime').textContent`), /consider shortening/);
    await escape();
  });

  await t.test('relay: suggested from who hears whom, sent via the relay, acked through it', async () => {
    directed('K9RLY', 'W1AW', 'W1AW SNR -08');                 // K9RLY hears us
    directed('N0FAR', 'K9RLY', 'K9RLY HEARTBEAT SNR -12');     // N0FAR hears K9RLY
    await sleep(300);
    await menu('Transmit', '[data-action="message"]');
    await page.waitFor(`document.querySelector('.cs-dialog [name="target"]')`);
    await ev(`(() => { const d = document.querySelector('.cs-dialog');
      const t = d.querySelector('[name="target"]'); t.value = 'N0FAR'; t.dispatchEvent(new Event('input', { bubbles: true }));
      d.querySelector('[name="text"]').value = 'Meet at noon'; })()`);
    await page.waitFor(`[...document.querySelectorAll('.cs-dialog [name="relay"] option')].some(o => o.value === 'K9RLY')`);
    assert.match(await ev(`document.querySelector('.cs-route-hint').textContent`), /You hear N0FAR, but there is no report of N0FAR hearing you.*Suggested relay: K9RLY/);
    await ev(`(() => { const s = document.querySelector('.cs-dialog [name="relay"]'); s.value = 'K9RLY'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.match(await ev(`document.querySelector('.cs-route-hint').textContent`), /K9RLY hears you \(-8 dB.*N0FAR hears K9RLY \(-12 dB/);
    await sleep(5200);
    const before = txCount();
    await click('.cs-btn[data-id="tx"]');
    await page.waitFor(`document.querySelector('.cs-confirm-text')`);
    assert.match(await ev(`document.querySelector('.cs-confirm-text').textContent`), /^K9RLY> N0FAR MSG ,[A-Y]\d\d,MEET AT NOON,\{\^%\}$/);
    await click('.cs-btn[data-id="yes"]');
    await waitTx(before + 1);
    const row = `[...document.querySelectorAll('#cs-message-table tbody tr')].find(r => r.textContent.includes('N0FAR via K9RLY'))`;
    await page.waitFor(`${row}?.querySelector('.cs-dlv-waiting')`);
    directed('K9RLY', 'W1AW', 'W1AW> ACK *DE* N0FAR');
    await page.waitFor(`${row}?.querySelector('.cs-dlv-acked')`);
  });

  await t.test('F!104 and F!505 reports: table, pins, details and the status board', async () => {
    const pins = await ev(`document.querySelectorAll('path.cs-statrep-dot').length`);
    directed('KE8UNW', '@SITREP', '@SITREP MSG F!104 2E0 ST[WV] GR[FM19BL] ROADS FLOODED ♢');
    directed('KN4AM', '@SITREP', '@SITREP F!505 33333333333333333333333333323330 ST[FL] GR[EL99HC] CT[VOLUSIA] ♢');
    await page.waitFor(`document.querySelectorAll('path.cs-statrep-dot').length === ${pins + 2}`);
    const row = cs => `[...document.querySelectorAll('#cs-statrep-table tbody tr[data-id]')].find(r => r.children[3].textContent === '${cs}')`;
    assert.equal(await ev(`${row('KE8UNW')}.children[5].textContent`), 'F!104');
    assert.match(await ev(`${row('KE8UNW')}.children[8].className`), /cs-st-2/);

    await ev(`${row('KN4AM')}.querySelector('.cs-remarks').click()`);
    await page.waitFor(`document.querySelectorAll('.cs-answers section div').length === 32`);
    assert.match(await ev(`document.querySelector('.cs-answers').textContent`), /Crime: Degraded.*Controlling authority: Critical/s);
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'f505.png'));
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);

    await menu('View', '[data-action="board"]');
    await page.waitFor(`document.querySelector('.cs-board tbody tr[data-id]')`);
    const board = cs => ev(`[...document.querySelectorAll('.cs-board tbody tr')].find(r => r.children[1]?.textContent === '${cs}')?.textContent.replace(/\\s+/g, ' ') || ''`);
    assert.match(await board('KE8UNW'), /Yellow.*FM19BL.*Overall.*Situation report active \(F!304\).*F!104/);
    assert.match(await board('KN4AM'), /Green.*Civil.*Crime.*F!505/);
    assert.match(await ev(`document.querySelector('.cs-dialog textarea').value`), /^STATUS SUMMARY .*KN4AM EL99HC \([^)]*\): CIVIL RED, CRIME YELLOW$/ms);
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'board.png'));
    // A new report updates the open board; "Problems only" hides stations without any
    directed('K7OK', '@SITREP', '@SITREP F!104 100 GR[CN87] ♢');
    await page.waitFor(`[...document.querySelectorAll('.cs-board tbody tr')].some(r => r.children[1].textContent === 'K7OK')`);
    await click('.cs-board-check input');
    assert.equal(await board('K7OK'), '');
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  });

  await t.test('F!104 and F!505 forms: filled in, confirmed, sent exactly as shown', async () => {
    const setVal = (sel, v) => ev(`(() => { const e = document.querySelector('.cs-dialog ' + ${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)};
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const lastTx = () => js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').at(-1)?.value;
    const send = async () => {
      await click('.cs-btn[data-id="tx"]');
      await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 2`);
      const shown = await ev(`document.querySelector('.cs-confirm-text').textContent`);
      await sleep(5200);   // the server spaces transmissions 5 s apart
      await click('.cs-btn[data-id="yes"]');
      await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
      assert.equal(lastTx(), shown);
      return shown;
    };
    await menu('Transmit', '[data-action="f104"]');
    await page.waitFor(`document.querySelector('.cs-dialog [name="overall"]')`);
    await setVal('[name="target"]', '@SITREP');
    await setVal('[name="state"]', 'ct');
    await page.waitFor(`document.querySelector('.cs-dialog .cs-airtime')?.textContent.includes('Choose the overall condition')`);
    await setVal('[name="overall"]', '2');
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'form104.png'));
    assert.match(await send(), /^@SITREP F!104 200 ST\[CT\] GR\[FN31PR\] #[A-L][A-Z0-4][A-X][A-Z0-3]$/);
    // An ACK from a station in the group is credited to the report
    js8.emit({ type: 'RX.DIRECTED', value: 'W1AW ACK F!104', params: { FROM: 'K4ABC', TO: 'W1AW', TEXT: 'W1AW ACK F!104 ♢', UTC: Date.now(), SNR: -9 } });
    await page.waitFor(`[...js8map.js8stat.records.values()].some(r => r.form === '104' && r.source === 'sent' && r.acks.includes('K4ABC'))`);

    await menu('Transmit', '[data-action="f505"]');
    await page.waitFor(`document.querySelectorAll('.cs-f505 select').length === 32`);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="state"]').value`), 'CT');   // remembered
    await click('[data-act="all-3"]');
    await setVal('[data-q="27"]', '2');
    await setVal('[name="place"]', 'Hartford');
    await page.waitFor(`/frames/.test(document.querySelector('.cs-dialog .cs-airtime')?.textContent)`);
    if (process.env.SCREENSHOT_DIR) await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'form505.png'));
    // Saved first, then reopened from the draft with every answer kept
    await ev(`[...document.querySelectorAll('.cs-dialog .cs-btn')].find(b => b.textContent === 'Save Only').click()`);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
    await page.waitFor(`[...js8map.js8stat.records.values()].some(r => r.form === '505' && r.source === 'saved')`);
    await page.waitFor(`document.querySelector('#cs-statrep-table .cs-src-saved')`);
    await ev(`document.querySelector('#cs-statrep-table .cs-src-saved').click()`);
    await click('.cs-btn[data-id="edit"]');
    await page.waitFor(`document.querySelectorAll('.cs-f505 select').length === 32 && document.querySelectorAll('.cs-dialog').length === 1`);
    assert.match(await send(), /^@SITREP F!505 3{27}23333 ST\[CT\] GR\[FN31PR\] CT\[HARTFORD\] #\w{4}$/);
    await page.waitFor(`[...js8map.js8stat.records.values()].filter(r => r.form === '505' && r.from === 'W1AW').map(r => r.source).join() === 'sent'`);
  });

  await t.test('F!305 and F!306 received; a request for F!304 opens the form; F!104 offers the others', async () => {
    const shot = name => process.env.SCREENSHOT_DIR && page.screenshot(path.join(process.env.SCREENSHOT_DIR, name));
    const setVal = (sel, v) => ev(`(() => { const e = document.querySelector('.cs-dialog ' + ${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)};
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const lastTx = () => js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE').at(-1)?.value;
    const send = async left => {
      await click('.cs-btn[data-id="tx"]');
      await page.waitFor(`document.querySelector('.cs-confirm-text')`);
      const shown = await ev(`document.querySelector('.cs-confirm-text').textContent`);
      await sleep(5200);
      await click('.cs-btn[data-id="yes"]');
      // The form closes once it is sent; the offer of other forms, if any, takes its place
      await page.waitFor(`document.querySelectorAll('.cs-dialog').length === ${left} && !document.querySelector('.cs-dialog [name="target"], .cs-confirm-text')`);
      assert.equal(lastTx(), shown);
      return shown;
    };
    const row = (table, cs) => `[...document.querySelectorAll('#${table} tbody tr[data-id]')].find(r => r.children[3].textContent === '${cs}')`;

    directed('KN4WX', '@SITREP', '@SITREP MSG F!305 3B12 DS[ICE STORM] ST[SE REGION] GR[EM73] AI[NET AT 2100] ♢');
    await page.waitFor(`document.querySelector('.cs-alert-title')?.textContent === 'ICE STORM'`);
    assert.match(await ev(`document.getElementById('cs-alert').textContent`), /F!305.*NET AT 2100.*SE REGION · EM73.*Currently happening.*Usually Reliable.*Confirmed/s);
    assert.equal(await ev(`document.querySelectorAll('.cs-alert-pin').length`), 1);
    await shot('alert305.png');
    await click('#cs-alert [data-act="close"]');
    await ev(`document.querySelector('.cs-alert-pin').click()`);
    assert.equal(await ev(`document.getElementById('cs-alert').classList.contains('hidden')`), false);
    await click('#cs-alert [data-act="close"]');

    directed('KN4PWR', '@SITREP', '@SITREP MSG F!306 83 ST[GA] GR[EM84] CT[ATHENS] ♢');
    await page.waitFor(row('cs-statrep-table', 'KN4PWR'));
    assert.match(await ev(`${row('cs-statrep-table', 'KN4PWR')}.children[9].className`), /cs-st-3/);
    await ev(`${row('cs-statrep-table', 'KN4PWR')}.querySelector('.cs-remarks').click()`);
    await page.waitFor(`document.querySelector('.cs-answer-list')`);
    assert.match(await ev(`document.querySelector('.cs-answer-list').textContent`), /Total power failure.*72hrs.*charging available/);
    await shot('ack306.png');
    await click('.cs-btn[data-id="ack"]');
    await page.waitFor(`document.querySelector('.cs-confirm-text')?.textContent === 'KN4PWR ACK F!306'`);
    await sleep(5200);   // the server spaces transmissions 5 s apart
    await click('.cs-btn[data-id="yes"]');
    await page.waitFor(`[...js8map.js8stat.records.values()].some(r => r.from === 'KN4PWR' && r.acks?.includes('W1AW'))`);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
    assert.equal(lastTx(), 'KN4PWR ACK F!306');

    directed('K9ASK', 'W1AW', 'W1AW E? F!304 ♢');
    await page.waitFor(row('cs-message-table', 'K9ASK'));
    await ev(`${row('cs-message-table', 'K9ASK')}.querySelector('.cs-msg').click()`);
    await click('.cs-btn[data-id="request"]');
    await page.waitFor(`document.querySelectorAll('.cs-questions select').length === 8`);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="target"]').value`), 'K9ASK');
    await click('[data-act="all-yes"]');
    await setVal('[data-q="5"]', '4');
    await shot('form304.png');
    assert.match(await send(0), /^K9ASK F!304 11111411 ST\[CT\] GR\[FN31PR\] #\w{4}$/);

    await menu('Transmit', '[data-action="f104"]');
    await setVal('[name="target"]', '@SITREP');
    await setVal('[name="overall"]', '3');
    await setVal('[name="report"]', 'P');
    await setVal('[name="alert"]', 'E');
    assert.match(await send(1), /F!104 3PE /);
    // An ACK naming a form goes to that form, not to whatever was sent last
    js8.emit({ type: 'RX.DIRECTED', value: 'W1AW ACK F!505', params: { FROM: 'K4ABC', TO: 'W1AW', TEXT: 'W1AW ACK F!505 ♢', UTC: Date.now(), SNR: -9 } });
    await page.waitFor(`[...js8map.js8stat.records.values()].some(r => r.form === '505' && r.source === 'sent' && r.acks.includes('K4ABC'))`);
    assert.equal(await ev(`[...js8map.js8stat.records.values()].some(r => r.answers === '3PE' && r.acks.length)`), false);
    await shot('offer.png');
    await click('.cs-btn[data-id="open-306"]');
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 1 && document.querySelectorAll('.cs-dialog [data-q]').length === 2`);
    await setVal('[data-q="0"]', '4');
    await setVal('[data-q="1"]', '2');
    await shot('form306.png');
    assert.match(await send(1), /^@SITREP F!306 42 ST\[CT\] GR\[FN31PR\] CT\[HARTFORD\] #\w{4}$/);
    await click('.cs-btn[data-id="open-305"]');          // the other one is still offered
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 1 && document.querySelectorAll('.cs-dialog [data-q]').length === 4`);
    await setVal('[name="title"]', 'Ice storm');
    await setVal('[name="place"]', 'New England');
    for (const [i, v] of ['2', 'A', '1', '0'].entries()) await setVal(`[data-q="${i}"]`, v);
    assert.equal(await ev(`document.querySelector('.cs-dialog [name="asMsg"]').checked`), false);
    await click('.cs-dialog [name="asMsg"]');   // kept in the draft, and sent as MSG below
    await shot('form305.png');
    // Saved, then reopened from the alert panel with everything kept
    await ev(`[...document.querySelectorAll('.cs-dialog .cs-btn')].find(b => b.textContent === 'Save Only').click()`);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0 && document.querySelector('#cs-alert [data-act="edit"]')`);
    await click('#cs-alert [data-act="edit"]');
    await page.waitFor(`document.querySelectorAll('.cs-dialog [data-q]').length === 4`);
    assert.match(await send(0), /^@SITREP MSG F!305 2A10 DS\[ICE STORM\] ST\[NEW ENGLAND\] #\w{4}$/);
    await page.waitFor(`[...js8map.js8stat.records.values()].filter(r => r.form === '305' && r.from === 'W1AW').map(r => r.source).join() === 'sent'`);
    await click('#cs-alert [data-act="close"]');
  });

  await t.test('group roster: reported, heard without a report, and silent stations', async () => {
    directed('N4CHK', '@AMRRON', '@AMRRON SNR?');   // heard on the group, no report
    await sleep(300);
    await menu('View', '[data-action="roster"]');
    await page.waitFor(`document.querySelector('.cs-roster tbody tr')`);
    await ev(`(() => { const s = document.querySelector('.cs-dialog [name="group"]'); s.value = '@AMRRON'; s.dispatchEvent(new Event('change')); })()`);
    const rows = await ev(`[...document.querySelectorAll('.cs-roster tbody tr')].map(r => r.children[0].textContent + ':' + r.className)`);
    assert.ok(rows.includes('KN4CRD:cs-roster-reported'), rows.join(' '));
    assert.ok(rows.includes('N4CHK:cs-roster-active'), rows.join(' '));
    assert.match(await ev(`document.querySelector('.cs-roster-summary').textContent`), /on @AMRRON: \d+ reported, \d+ heard without a report, 0 silent/);
    await escape();
  });

  await t.test('a group heard only in partial frames is flagged (not added in JS8CALL)', async () => {
    for (const call of ['K1GH', 'K2GH', 'K3GH']) {
      js8.emit({ type: 'RX.ACTIVITY', value: `${call}: @GHOSTNET NET TONIGHT`, params: { UTC: Date.now() - 1000, SNR: -5, DIAL: 7078000, OFFSET: 900 } });
    }
    await page.waitFor(`js8map.js8stat.groupWarnings.includes('@GHOSTNET')`);
    await page.waitFor(`[...document.querySelectorAll('.cs-toast')].some(t => t.textContent.includes('@GHOSTNET'))`);
    await menu('View', '[data-action="roster"]');
    await page.waitFor(`document.querySelector('.cs-dialog [name="group"]')`);
    await ev(`(() => { const s = document.querySelector('.cs-dialog [name="group"]'); s.value = '@GHOSTNET'; s.dispatchEvent(new Event('change')); })()`);
    assert.equal(await ev(`document.querySelector('.cs-roster-warning').hidden`), false);
    assert.match(await ev(`document.querySelector('.cs-roster-warning').textContent`), /not one of your groups in JS8CALL/);
    await escape();
  });

  await t.test('clock check: decodes arriving off-time turn the CLOCK indicator amber', async () => {
    assert.equal(await ev(`document.getElementById('cs-clock-state').className`), 'cs-clock-unknown');
    for (let i = 0; i < 6; i++) {
      js8.emit({ type: 'RX.ACTIVITY', value: `K${i}CLK: @HB HEARTBEAT FN42`,
        params: { UTC: Date.now() - 1000, SNR: -5, DIAL: 7078000, OFFSET: 900, TDRIFT: 1.6 } });
    }
    await page.waitFor(`document.getElementById('cs-clock-state').className === 'cs-clock-warn'`);
    assert.equal(await ev(`document.getElementById('cs-clock-state').textContent`), 'CLOCK +1.6 s');
    assert.match(await ev(`document.getElementById('cs-clock-state').title`), /GPS/);
  });

  await t.test('HTML in radio messages is shown as text and never runs', async () => {
    const evil = '<img class=evil src=x onerror=window.pwned=1>';
    for (const [n, text] of [`,EM73,1,X01,+,${evil},{&%}`, `,EM73,6,X02,1,${evil},{##}`, `,X03,3,${evil},${evil},{%%}`,
                             `MSG ${evil}`, `F!305 3A11 DS[${evil}] ST[${evil}] GR[EM73] AI[${evil}] ${evil}`,
                             `F!104 3EE ST[VA] GR[EM73] FM[${evil}] CT[${evil}] ${evil}`].entries()) {
      js8.emit({ type: 'RX.DIRECTED', value: '', params: { FROM: `K${n}EVL`, TO: '@AMRRON', TEXT: `K${n}EVL: @AMRRON ${text}`,
        UTC: Date.now() - 500, SNR: -5, DIAL: 7078000, OFFSET: 1100, GRID: 'EM73' } });
    }
    await page.waitFor(`document.querySelector('#cs-statrep-table').textContent.includes('K5EVL')`);
    await page.waitFor(`document.querySelector('#cs-message-table').textContent.includes('K3EVL')`);
    const escape = () => ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    for (const [table, call] of [['statrep', 'K0EVL'], ['statrep', 'K1EVL'], ['statrep', 'K5EVL'], ['message', 'K3EVL']]) {
      await ev(`[...document.querySelectorAll('#cs-${table}-table tbody tr')].find(r => r.textContent.includes('${call}')).lastElementChild.click()`);
      assert.match(await page.waitFor(`document.querySelector('.cs-dialog-body')?.textContent`), /<img class=evil/i, call);
      await escape();
    }
    for (const action of ['board', 'roster', 'alerts']) { await menu('View', `[data-action="${action}"]`); await sleep(200); await escape(); }
    await ev(`document.querySelector('.station-item[data-callsign="K3EVL"]').click()`);
    await page.waitFor(`document.getElementById('detail-messages')?.textContent.includes('<img class=evil')`);
    await sleep(200);
    assert.equal(await ev(`document.querySelectorAll('.evil').length`), 0);
    assert.equal(await ev(`typeof window.pwned`), 'undefined');
    await ev(`document.querySelector('#cs-alert [data-act="close"]')?.click()`);
  });

  await t.test('a damaged report or message can be asked for again', async () => {
    const button  = id => `document.querySelector('.cs-dialog .cs-btn[data-id="${id}"]')`;
    const topDlg  = `[...document.querySelectorAll('.cs-dialog')].pop()`;
    const confirm = `${topDlg}?.querySelector('.cs-confirm-text')?.textContent`;
    const find    = (table, call) => `[...document.querySelectorAll('#cs-${table}-table tbody tr')].find(r => r.children[3]?.textContent === '${call}')`;
    const open    = async (table, call) => { await page.waitFor(`!!${find(table, call)}`); await ev(`${find(table, call)}.lastElementChild.click()`); await page.waitFor(`document.querySelector('.cs-dialog')`); };
    const escape  = async () => { await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await sleep(50); };
    const shot    = name => process.env.SCREENSHOT_DIR && page.screenshot(path.join(process.env.SCREENSHOT_DIR, name));
    const code    = `#${encodeDatecode(at)}`, answers = '3'.repeat(32);

    directed('K5TAIL', '@SITREP', `@SITREP  [LA] GR[EM40UP] ${code} *`);
    directed('K5CUT',  '@SITREP', `@SITREP  F!505 33333333333333*33323333 ST[FL] GR[EL99HC] ${code} *`);
    directed('K5GAP',  '@SITREP', '@SITREP ,EM73TU,1,M55,111111111112,ROAD <IMG CLASS=EVIL> CL*D,{&%} *');
    directed('K5FINE', '@SITREP', '@SITREP GOOD MORNING ALL STATIONS *');

    // Its form number was lost, so the operator chooses; the exact text is shown before anything is sent
    await open('statrep', 'K5TAIL');
    assert.equal(await ev(`${button('again')}.disabled`), false, 'nothing else was heard from it since');
    await shot('ask.png');
    await ev(`${button('report')}.click()`);
    await page.waitFor(`${topDlg}.querySelector('select[name="report"]')`);
    assert.equal(await ev(`${topDlg}.querySelector('select').value`), '104');
    await shot('ask-report.png');
    await ev(`${topDlg}.querySelector('select').value = '304'`);
    await ev(`${topDlg}.querySelector('[data-id="next"]').click()`);
    await page.waitFor(`${confirm} === 'K5TAIL E? F!304'`);
    for (let i = 0; i < 3; i++) await escape();
    assert.equal(await ev(`document.querySelectorAll('.cs-dialog').length`), 0);

    // Once the station has sent anything else, JS8CALL would repeat that instead
    directed('K5TAIL', '@HB', '@HB HEARTBEAT EM40 *', { UTC: Date.now() });
    await page.waitFor(`js8map.stationData.get('K5TAIL').messages.some(m => m.text.includes('HEARTBEAT'))`);
    await open('statrep', 'K5TAIL');
    assert.deepEqual(await ev(`[${button('again')}.disabled, ${button('report')}.disabled]`), [true, false]);
    assert.match(await ev(`document.querySelector('.cs-partial').textContent`), /K5TAIL has sent something else since/);
    await escape();

    // An ordinary report with a gap has no number to ask for; one that is whole offers neither
    await open('statrep', 'K5GAP');
    assert.deepEqual(await ev(`[!!${button('again')}, !!${button('report')}, document.querySelectorAll('.EVIL, .evil').length]`), [true, false, 0]);
    assert.match(await ev(`document.querySelector('.cs-partial').textContent`), /As received: .*<IMG CLASS=EVIL> CL\*D/);
    await shot('ask-gap.png');
    await escape();
    await open('message', 'K5FINE');
    assert.deepEqual(await ev(`[!!${button('again')}, !!${button('report')}, !!document.querySelector('.cs-partial')]`), [false, false, false]);
    await escape();

    // Asked for by the number that did arrive, or as a repeat, which is sent and noted on the message
    await open('message', 'K5CUT');
    await ev(`${button('report')}.click()`);
    await page.waitFor(`${confirm} === 'K5CUT E? F!505'`);
    await escape();
    await ev(`${button('again')}.click()`);
    await page.waitFor(`${confirm} === 'K5CUT AGN?'`);
    await shot('ask-repeat.png');
    await sleep(5200);   // the gap since the last transmission
    const sent = () => js8.sent.filter(q => q.type === 'TX.SEND_MESSAGE');
    const before = sent().length;
    await ev(`${topDlg}.querySelector('[data-id="yes"]').click()`);
    for (let i = 0; i < 50 && sent().length === before; i++) await sleep(100);
    assert.deepEqual(sent().slice(before).map(q => q.value), ['K5CUT AGN?']);
    await page.waitFor(`document.querySelectorAll('.cs-dialog').length === 0`);
    await open('message', 'K5CUT');
    assert.match(await ev(`document.querySelector('.cs-partial').textContent`), /You asked for a repeat at/);
    await shot('ask-message.png');
    await escape();

    // The repeat arrives whole and takes the damaged one's place
    directed('K5CUT', '@SITREP', `@SITREP  F!505 ${answers} ST[FL] GR[EL99HC] ${code} *`);
    await page.waitFor(`!!${find('statrep', 'K5CUT')} && !${find('message', 'K5CUT')}`);
  });

  await t.test('the app says plainly that JS8Stat is not CommStat', async () => {
    assert.equal(await ev(`document.getElementById('btn-js8stat').textContent`), 'JS8Stat');
    assert.match(await ev(`document.getElementById('btn-js8stat').title`), /not CommStat/);
    await menu('View', '[data-action="about"]');
    await page.waitFor(`document.querySelector('.cs-dialog')`);
    assert.equal(await ev(`document.querySelector('.cs-dialog-title').textContent`), 'About JS8Stat');
    assert.match(await ev(`document.querySelector('.cs-dialog-body').textContent`), /JS8Stat is not CommStat\..*not a new version of CommStat/s);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  });

  if (process.env.SCREENSHOT_DIR) {
    fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
    await click('#btn-js8stat');
    await click('#btn-js8stat');
    await sleep(500);
    await page.screenshot(path.join(process.env.SCREENSHOT_DIR, 'js8stat.png'));
  }

  await t.test('no errors in the browser console', () => {
    assert.deepEqual(page.errors, []);
  });
});
