'use strict';

// The groups the operator has added in JS8CALL. Its TCP API has no query for
// them, so they are read (never written) from JS8CALL's settings file.

const fs   = require('fs');
const os   = require('os');
const path = require('path');

/** Folders where JS8CALL keeps its settings file on this system. */
function settingsDirs(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32')  return [path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'JS8Call')];
  if (platform === 'darwin') return [path.join(home, 'Library', 'Preferences')];
  return [env.XDG_CONFIG_HOME || path.join(home, '.config')];
}

/** The current MyGroups list from the text of a JS8Call.ini file, as "@NAME". */
function parseGroups(ini) {
  let section = '';
  for (const line of String(ini).split(/\r?\n/)) {
    const head = line.match(/^\[(.+)\]$/);
    if (head) { section = head[1]; continue; }
    // Other saved profiles are in the same file as "Configuration\MyGroups=".
    const m = section === 'Configuration' && line.match(/^MyGroups=(.*)$/);
    if (!m) continue;
    // Qt writes a leading "@" as "@@", and an empty list as "@Invalid()".
    const groups = m[1].replace(/"/g, '').split(',').map(g => g.trim().toUpperCase().replace(/^@@/, '@'));
    return [...new Set(groups.filter(g => /^@[A-Z0-9]{2,12}$/.test(g)))];
  }
  return [];
}

/** Groups from the most recently saved JS8CALL settings file; [] if there is none. */
async function readJS8CallGroups(dirs = settingsDirs()) {
  let newest = null;
  for (const dir of dirs) {
    let names;
    try { names = await fs.promises.readdir(dir); } catch { continue; }
    // "JS8Call.ini", or "JS8Call - NAME.ini" when started with --rig-name
    for (const name of names.filter(n => /^JS8Call( - .+)?\.ini$/i.test(n))) {
      const file = path.join(dir, name);
      try {
        const { mtimeMs } = await fs.promises.stat(file);
        if (!newest || mtimeMs > newest.mtimeMs) newest = { file, mtimeMs };
      } catch { /* removed meanwhile */ }
    }
  }
  if (!newest) return [];
  try { return parseGroups(await fs.promises.readFile(newest.file, 'utf8')); } catch { return []; }
}

module.exports = { settingsDirs, parseGroups, readJS8CallGroups };
