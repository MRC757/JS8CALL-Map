'use strict';

const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

const { parseGroups, readJS8CallGroups } = require('../lib/js8call-groups');

test('groups come from the current JS8CALL profile only', () => {
  const ini = ['[MultiSettings]', 'CurrentName=Default', '', '[Configuration]', 'MyCall=W1AW',
    'MyGroups=@@AMRRON, @@TACDA, @@AMRRON', '[Common]', 'MyGroups=@@NOPE', 'Configuration\\MyGroups=@@OLD'].join('\r\n');
  assert.deepEqual(parseGroups(ini), ['@AMRRON', '@TACDA']);
});

test('one group, no groups, and junk', () => {
  assert.deepEqual(parseGroups('[Configuration]\nMyGroups=@@AMRRON'), ['@AMRRON']);
  assert.deepEqual(parseGroups('[Configuration]\nMyGroups=@Invalid()'), []);
  assert.deepEqual(parseGroups('[Configuration]\nMyGroups='), []);
  assert.deepEqual(parseGroups(''), []);
});

test('the most recently saved settings file is used; a missing one is not an error', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'js8map-ini-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(await readJS8CallGroups([path.join(dir, 'none')]), []);
  const write = (name, group, age) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, `[Configuration]\nMyGroups=@@${group}\n`);
    fs.utimesSync(f, new Date(Date.now() - age), new Date(Date.now() - age));
  };
  write('JS8Call.ini', 'OLD', 60_000);
  write('JS8Call - FT991.ini', 'NEW', 0);
  assert.deepEqual(await readJS8CallGroups([dir]), ['@NEW']);
});
