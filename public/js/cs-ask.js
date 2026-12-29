// Reports and messages that lost something on the air: what the operator is told
// about them, and the two ways to ask for them again. Nothing is asked by itself.

import { stationData } from './state.js';
import { escHtml } from './util.js';
import { cs, settings, baseCall, fmtShort, openDialog, confirmAndSend, transmitBlocker } from './js8stat.js';
import { FORM_TITLES } from './cs-forms.js';

const REPEAT_WITHIN = 60 * 60_000;   // after this the station has very likely sent something else
const NOBODY = 'UNKNOWN';            // sender of a message that came without its first part

export const isDamaged = r => r.source === 'rf' && !!(r.damaged || r.partial || r.from === NOBODY);

/** The station we heard it from, which is the one that can repeat it. */
const heardFrom = r => r.forwardedBy || /- Relayed by: ([A-Z0-9/]+)$/.exec(r.text || '')?.[1] || r.from;

/** The numbered form it is (part of): '104', '' when its number was lost, or null when it is no form. */
const formOf = r => r.form || /^F!(\d{3})\b/i.exec(r.received || r.text || '')?.[1] || (r.partial ? '' : null);

const squash = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Why asking for a repeat would not bring this message, or ''. JS8CALL repeats the last
 * thing the station sent, whatever it was: a heartbeat or an automatic reply counts too.
 */
export function repeatProblem(r, now = Date.now()) {
  const call = heardFrom(r);
  if (now - r.utc > REPEAT_WITHIN) return `this was heard more than an hour ago, and JS8CALL only repeats the last thing ${call} sent`;
  const sent  = squash(r.received || r.text);
  const later = (stationData.get(call)?.messages || []).some(m => m.utc > r.utc + 5000 && !squash(m.text).includes(sent));
  return later ? `${call} has sent something else since, and JS8CALL only repeats the last thing sent` : '';
}

/** What was lost, and what can be done about it, for the record's window. */
export function damageHtml(r) {
  if (!isDamaged(r)) return '';
  const p = [];
  if (r.partial) p.push('The start of this form was lost on the air, so which form it was and its answers aren\'t known.');
  else if (r.from === NOBODY) p.push('The start of this was lost on the air, and with it the sender\'s callsign, so there is no station to ask for it.');
  else p.push('Part of this was probably lost on the air. JS8CALL marks a gap with * or a similar sign.');
  if (r.received && r.kind !== 'message' && !r.partial) p.push(`As received: <span class="cs-mono">${escHtml(r.received)}</span>`);
  if (r.from !== NOBODY) {
    if (r.askedAt) p.push(`<b>You asked for ${r.asked === 'AGN?' ? 'a repeat' : escHtml(r.asked.replace(/^E\? /, ''))} at ${escHtml(fmtShort(r.askedAt))} UTC.</b>`);
    const problem = repeatProblem(r);
    if (problem) p.push(`<b>Ask to Repeat</b> is off: ${escHtml(problem)}.`);
    if (r.kind !== 'message' || r.msgId || formOf(r)) p.push('If it arrives whole, it replaces this one.');
  }
  return `<div class="cs-partial">${p.map(t => `<p>${t}</p>`).join('')}</div>`;
}

/** JS8CALL's AGN?: the station's JS8CALL sends its last message again. */
const askRepeat = r => confirmAndSend('ask', { call: heardFrom(r), recordId: r.id, speed: settings.speed },
  `${heardFrom(r)}'s JS8CALL sends its last message again by itself, if its automatic replies (AUTO) are on.`);

/** JS8Spotter's E?: the station sends the numbered report it has ready. */
const askReport = (r, report) => confirmAndSend('ask', { call: r.from, report, recordId: r.id, speed: settings.speed },
  `JS8Spotter sends its F!${report} by itself if ${r.from} has one ready and lets you ask. Otherwise it depends on the operator seeing this.`);

/** The form's number was lost: let the operator choose, starting from the form this station sent last. */
function chooseReport(r) {
  const last = [...cs.records.values()].filter(x => x.form && x.source === 'rf' && baseCall(x.from) === baseCall(r.from))
    .sort((a, b) => b.utc - a.utc)[0];
  openDialog({
    title: `Ask for Report — ${r.from}`,
    width: 480,
    body: `<p>The form's number was lost. Which report do you want ${escHtml(r.from)} to send?</p>
      <label class="cs-field"><span>Report</span><select name="report">${FORM_TITLES.map(([n, title]) =>
        `<option value="${n}"${n === (last?.form || '104') ? ' selected' : ''}>${escHtml(title)}</option>`).join('')}</select></label>`,
    buttons: [
      { label: 'Cancel', color: 'gray' },
      { label: 'Next', color: 'blue', id: 'next', action: async dlg => {
        if (!await askReport(r, dlg.body.querySelector('select').value)) return false;
      } },
    ],
  });
}

/** Buttons for a damaged record's window: { id, label, title, disabled, action }; action → false keeps the window open. */
export function askButtons(r) {
  if (!isDamaged(r) || r.from === NOBODY) return [];
  const blocker = transmitBlocker();
  const problem = blocker || repeatProblem(r);
  const form    = formOf(r);
  return [
    { id: 'again', label: 'Ask to Repeat', color: 'blue', disabled: !!problem, title: problem || `Send ${heardFrom(r)} AGN?`,
      action: async () => { if (!await askRepeat(r)) return false; } },
    ...(form === null ? [] : [{ id: 'report', label: 'Ask for Report', color: 'blue', disabled: !!blocker,
      title: blocker || `Send ${r.from} E? F!${form || '…'}`,
      action: async () => { if (!form) chooseReport(r); else if (!await askReport(r, form)) return false; } }]),
  ];
}
