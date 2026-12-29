// Status board: one line per reporting station with its current conditions,
// worst first, and a short plain-text summary to read or pass on over a net.

import { escHtml } from './util.js';
import { on, knownGroups, STATUS_NAMES, asOf, formName, fmtShort, openDialog, toast } from './js8stat.js';
import { boardFor, problemsOf, summaryText } from './cs-board-data.js';
import { openDetail, locateRecord } from './cs-statreps.js';

const PERIODS = [[12, 'Last 12 hours'], [24, 'Last 24 hours'], [72, 'Last 3 days'], [168, 'Last 7 days']];

const ago = ms => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function rowHtml(s, now) {
  const newest = s.reports[0];
  const kinds = [...new Set(s.reports.map(formName))].join(', ');
  const problems = problemsOf(s).map(p =>
    `<span class="cs-board-problem${p.v ? ` cs-st-${escHtml(p.v)}` : ''}">${escHtml(p.text)}</span>`).join(' ');
  return `<tr data-id="${newest.id}">
    <td class="cs-board-overall cs-st-${escHtml(s.status[0])}">${escHtml(STATUS_NAMES[s.status[0]])}</td>
    <td class="cs-bold">${escHtml(s.call)}</td>
    <td class="cs-mono">${s.grid ? `<a href="#" class="cs-link" data-act="locate" title="Show on the map">${escHtml(s.grid)}</a>` : '—'}</td>
    <td class="cs-board-problems">${problems || (s.worst ? 'None reported' : 'Conditions unknown')}</td>
    <td>${escHtml(fmtShort(asOf(newest)))} <span class="cs-hint">(${ago(now - asOf(newest))})</span></td>
    <td>${escHtml(kinds)}</td>
  </tr>`;
}

async function copyText(area) {
  try { await navigator.clipboard.writeText(area.value); }
  catch { area.select(); if (!document.execCommand('copy')) { toast('Select the text and copy it with Ctrl+C', 'warn'); return; } }   // plain http over the LAN
  toast('Summary copied');
}

let current = null;   // the open board's { dlg, render }
const live = () => { if (current?.dlg.el.isConnected) current.render(); };
for (const event of ['record', 'remove', 'reset']) on(event, live);

export function openBoard() {
  let hours = 24, group = '', onlyProblems = false;
  const dlg = openDialog({
    title: 'Status Board',
    width: 940,
    body: `
      <div class="cs-form-row cs-board-options">
        <label class="cs-field"><span>Period</span>
          <select name="hours">${PERIODS.map(([h, l]) => `<option value="${h}"${h === hours ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="cs-field"><span>Group</span>
          <select name="group"><option value="">All groups</option>${knownGroups().map(g => `<option>${escHtml(g)}</option>`).join('')}</select></label>
        <label class="cs-board-check"><input type="checkbox" name="problems"> Problems only</label>
      </div>
      <p class="cs-roster-summary"></p>
      <div class="cs-roster-wrap cs-board-wrap"><table class="cs-table cs-board">
        <thead><tr><th>Overall</th><th>Station</th><th>Grid</th><th>Problems</th><th>As of (UTC)</th><th>Reports</th></tr></thead>
        <tbody></tbody></table></div>
      <label class="cs-field cs-field-wide"><span>Summary to read or pass on</span>
        <textarea name="summary" rows="6" readonly></textarea></label>
      <p class="cs-hint">Each condition comes from the station's newest report that gives a value for it. Click a station for its latest report.</p>`,
    buttons: [
      { label: 'Close', color: 'gray' },
      { label: 'Copy Summary', color: 'blue', id: 'copy', action: async d => { await copyText(d.body.querySelector('textarea')); return false; } },
    ],
  });
  const root = dlg.body;
  const field = name => root.querySelector(`[name="${name}"]`);

  const render = () => {
    const now  = Date.now();
    const rows = boardFor({ hours, group, now });
    const bad  = rows.filter(s => s.problem).length;
    root.querySelector('.cs-roster-summary').textContent =
      `${rows.length} station${rows.length === 1 ? '' : 's'} reporting, ${bad || 'none'} with problems.`;
    const shown = onlyProblems ? rows.filter(s => s.problem) : rows;
    root.querySelector('tbody').innerHTML = shown.map(s => rowHtml(s, now)).join('')
      || `<tr class="cs-empty"><td colspan="6">${rows.length ? 'No problems reported in this period.' : 'No status reports in this period.'}</td></tr>`;
    const text = summaryText(rows, { hours, group, now });
    if (field('summary').value !== text) field('summary').value = text;   // keep a selection being copied
  };
  field('hours').addEventListener('change', e => { hours = Number(e.target.value); render(); });
  field('group').addEventListener('change', e => { group = e.target.value; render(); });
  field('problems').addEventListener('change', e => { onlyProblems = e.target.checked; render(); });
  root.querySelector('tbody').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    e.preventDefault();
    const id = Number(tr.dataset.id);
    if (e.target.closest('[data-act="locate"]')) { dlg.close(); locateRecord(id); }
    else openDetail(id);
  });
  current = { dlg, render };
  render();
  return dlg;
}
