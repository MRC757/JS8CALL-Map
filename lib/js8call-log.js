'use strict';

// JS8CALL's DIRECTED.TXT: a log of every directed and group message it decoded,
// written whether or not the map is running. Reading it (never writing) brings
// in the reports heard while the map was closed.
//
//   2026-12-28 19:59:12 <tab> 7.078000 <tab> 1600 <tab> +04 <tab> KE8UNW: @SITREP MSG … ♢
//   (UTC, dial MHz, audio offset, SNR, "FROM: text")

const fs   = require('fs');
const os   = require('os');
const path = require('path');

const MAX_READ = 16 * 1024 * 1024;   // only the end of a very large log is read

/** The folder that holds JS8CALL's data folder(s) on this system. */
function dataRoot(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32')  return env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return env.XDG_DATA_HOME || path.join(home, '.local', 'share');
}

/** The most recently written DIRECTED.TXT, or null if there is none. */
async function findDirectedLog(root = dataRoot()) {
  let names;
  try { names = await fs.promises.readdir(root); } catch { return null; }
  let newest = null;
  // "JS8Call", or "JS8Call - NAME" when started with --rig-name
  for (const name of names.filter(n => /^JS8Call( - .+)?$/i.test(n))) {
    const file = path.join(root, name, 'DIRECTED.TXT');
    try {
      const { mtimeMs } = await fs.promises.stat(file);
      if (!newest || mtimeMs > newest.mtimeMs) newest = { file, mtimeMs };
    } catch { /* no log in this folder */ }
  }
  return newest && newest.file;
}

const LINE_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([A-Z0-9/]+):\s*(.*\S)\s*$/;

const num = s => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : undefined);

/** One log line as { utc, freq, offset, snr, from, text }; null if it isn't a message. */
function parseLogLine(line) {
  const m = LINE_RE.exec(line);
  if (!m) return null;
  const utc = Date.parse(`${m[1]}T${m[2]}Z`);
  if (!Number.isFinite(utc)) return null;
  const mhz = num(m[3]);
  return { utc, freq: mhz && Math.round(mhz * 1e6), offset: num(m[4]), snr: num(m[5]), from: m[6], text: m[7] };
}

/** Messages logged at or after `since` (epoch ms), oldest first. Throws if the file can't be read. */
async function readDirectedLog(file, since = 0, maxBytes = MAX_READ) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    const { bytesRead } = await fh.read(buf, 0, buf.length, start);
    const lines = buf.toString('utf8', 0, bytesRead).split(/\r?\n/);
    if (start > 0) lines.shift();   // probably cut in the middle
    return lines.map(parseLogLine).filter(e => e && e.utc >= since);
  } finally {
    await fh.close();
  }
}

module.exports = { dataRoot, findDirectedLog, parseLogLine, readDirectedLog };
