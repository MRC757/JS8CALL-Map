'use strict';

// Rebuilds group messages whose first frame wasn't decoded. That frame carries
// the sender's callsign, so without it JS8CALL reports no directed message and
// passes on only loose frames: "@SITREP  ", "RRSR KJ4QE", "O,V29".

const FIRST = 1, LAST = 2;                       // JS8CALL's BITS flags
const PERIOD_MS = { 0: 15_000, 1: 10_000, 2: 6_000, 4: 30_000, 8: 4_000 };   // by SPEED
const OFFSET_HZ = 6;                             // drift allowed between frames
const CHATTER   = /^@(ALLCALL|HB|CQ)\b/i;

/** @param {Function} onMessage called with { text, utc, freq, offset, snr } for each whole message */
function createFragmentAssembler(onMessage) {
  let open = [];   // messages being received, one per audio offset

  /** Handle one RX.ACTIVITY frame. `text` must be untrimmed: words are split across frames. */
  return function frame({ text, bits, speed = 0, utc, freq, offset, snr }) {
    if (!text || !Number.isFinite(bits) || !Number.isFinite(offset) || !Number.isFinite(utc)) return;
    const period = PERIOD_MS[speed] || PERIOD_MS[0];
    open = open.filter(m => utc - m.utc < 60_000);

    let msg = open.find(m => m.speed === speed && Math.abs(m.offset - offset) <= OFFSET_HZ);
    if (msg && utc - msg.utc < period / 2 && text === msg.lastText) return;   // same frame decoded twice
    // A new transmission, or a frame missed in between: what we have can't be completed.
    if (msg && ((bits & FIRST) || Math.abs(utc - msg.utc - period) > period / 2)) {
      open.splice(open.indexOf(msg), 1);
      msg = null;
    }
    if (!msg) {
      // With its first frame a message has a sender and is handled as usual; it is
      // followed here only so that its later frames aren't mistaken for a new one.
      const known = !!(bits & FIRST);
      if (!known && (!/^@[A-Z0-9]{2,12}(\s|$)/i.test(text) || CHATTER.test(text))) return;
      msg = { text: '', speed, known };
      open.push(msg);
    }
    Object.assign(msg, { text: msg.text + text, lastText: text, utc, freq, offset, snr });
    if (bits & LAST) {
      open.splice(open.indexOf(msg), 1);
      if (!msg.known) onMessage({ text: msg.text.replace(/\s+/g, ' ').trim(), utc, freq, offset, snr });
    }
  };
}

module.exports = { createFragmentAssembler };
