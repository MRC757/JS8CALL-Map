'use strict';

// Rebuilds group messages from single frames, for the ones JS8CALL doesn't
// report as a directed message: when it missed the first frame, which carries
// the sender's callsign, or mixed it up with another station a few Hz away.
// Example: "KF0ENS: ", "@TACDA  ", "RRSR KJ4QE", "O,Y14".

const FIRST = 1, LAST = 2;                       // JS8CALL's BITS flags
const PERIOD_MS = { 0: 15_000, 1: 10_000, 2: 6_000, 4: 30_000, 8: 4_000 };   // by SPEED
const OFFSET_HZ = 6;                             // drift allowed between frames
const GROUP     = /^@(?!(?:ALLCALL|HB|CQ)\b)[A-Z0-9]{2,12}(\s|$)/i;

/**
 * @param {Function} onMessage called with { from, text, utc, freq, offset, snr } for each
 *                             whole group message; `from` is '' if its first frame was missed
 */
function createFragmentAssembler(onMessage) {
  let open = [];   // transmissions being received

  /** Handle one RX.ACTIVITY frame. `text` must be untrimmed: words are split across frames. */
  return function frame({ text, bits, speed = 0, utc, freq, offset, snr }) {
    if (!text || !Number.isFinite(bits) || !Number.isFinite(offset) || !Number.isFinite(utc)) return;
    const period = PERIOD_MS[speed] || PERIOD_MS[0];
    open = open.filter(m => utc - m.utc < 60_000);

    // Nearest first: two stations can be only a few Hz apart.
    const near = open.filter(m => m.speed === speed && Math.abs(m.offset - offset) <= OFFSET_HZ)
      .sort((a, b) => Math.abs(a.offset - offset) - Math.abs(b.offset - offset));
    if (near.some(m => Math.abs(utc - m.utc) < period / 2 && m.lastText === text)) return;   // decoded twice

    let msg;
    if (bits & FIRST) {
      // Any other transmission nearby carries on: this is a different station.
      // Followed even when it isn't for a group, so its later frames aren't
      // mistaken for the start of a new message.
      const call = text.match(/^([A-Z0-9/]{3,12}):\s*$/i);
      msg = { from: call ? call[1].toUpperCase() : null, text: '' };
    } else {
      // The next frame comes one period after the last; otherwise one was missed.
      msg = near.find(m => Math.abs(utc - m.utc - period) <= period / 2);
      if (!msg && GROUP.test(text)) msg = { from: '', text: '' };
      if (!msg) return;
      msg.text += text;
    }
    if (!open.includes(msg)) open.push(msg);
    Object.assign(msg, { lastText: text, speed, utc, freq, offset, snr });
    if (bits & LAST) {
      open.splice(open.indexOf(msg), 1);
      if (msg.from !== null && GROUP.test(msg.text)) {
        onMessage({ from: msg.from, text: msg.text.replace(/\s+/g, ' ').trim(), utc, freq, offset, snr });
      }
    }
  };
}

module.exports = { createFragmentAssembler };
