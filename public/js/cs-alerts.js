// Group alerts: shown over the map in the JS8Stat alert style, newest first,
// with previous/next, delete and close.

import { map } from './map.js';
import { escHtml } from './util.js';
import { answersOf } from './mcforms.js';
import { openDraft, isDraft } from './cs-forms.js';
import { damageHtml, askButtons } from './cs-ask.js';
import { settings, on, recordsOf, ALERT_COLORS, asOf, fmtFull, lines, confirmDialog, request, playSound, toast,
  transmitBlocker, canAcknowledge, confirmAndAcknowledge } from './js8stat.js';

let list  = [];   // alerts passing the filters, newest first
let index = 0;
let open  = false;

const { gridToLatLon } = globalThis.Grid;
const pinLayer = L.layerGroup().addTo(map);

const el = () => document.getElementById('cs-alert');

/** A triangle for each F!305 that names the grid it is about; clicking it opens the alert. */
function renderPins() {
  pinLayer.clearLayers();
  if (!settings.showPins) return;
  for (const r of list) {
    const pos = r.grid && gridToLatLon(r.grid);
    if (!pos) continue;
    const [, bg, fg] = ALERT_COLORS[r.color];
    L.marker([pos.lat, pos.lon], {
      pane: 'statrepPane', title: `F!305: ${r.title}`,
      icon: L.divIcon({ className: 'cs-alert-pin', iconSize: [22, 20], iconAnchor: [11, 13],
        html: `<svg width="22" height="20" viewBox="0 0 22 20"><path d="M11 1.5 20.5 18.5H1.5Z" fill="${bg}" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>
               <path d="M11 7v5.5M11 14.5v2" stroke="${fg}" stroke-width="2"/></svg>` }),
    }).on('click', () => { index = list.findIndex(a => a.id === r.id); open = index >= 0; index = Math.max(0, index); render(); }).addTo(pinLayer);
  }
}

/** What an F!305 adds to a plain alert: where, when, and how far to trust it. */
function formHtml(r) {
  const facts = [['Affected area', [r.place, r.grid].filter(Boolean).join(' · ') || 'Not given'], ...answersOf(r)];
  return `<div class="cs-alert-facts">${facts.map(([k, v]) => `<div><span>${escHtml(k)}:</span> ${escHtml(v)}</div>`).join('')}</div>`;
}

function refreshList() {
  list = recordsOf('alert');
  renderPins();
  if (index >= list.length) index = Math.max(0, list.length - 1);
}

function render() {
  const box = el();
  if (!open || !list.length) { box.classList.add('hidden'); open = open && list.length > 0; return; }
  const r = list[index];
  const [name, bg, fg] = ALERT_COLORS[r.color] || ALERT_COLORS[1];
  box.innerHTML = `
    <div class="cs-alert-head" style="background:${bg};color:${fg}">
      <span class="cs-alert-level">${r.form ? `F!${escHtml(r.form)} AWARENESS/ALERT` : `${escHtml(name.toUpperCase())} ALERT`}</span>
      <span class="cs-alert-pos">${index + 1} of ${list.length}</span>
    </div>
    <div class="cs-alert-title">${escHtml(r.title || 'No description')}</div>
    <div class="cs-alert-message">${lines(r.message).map(escHtml).join('<br>')}</div>
    ${r.form ? formHtml(r) : ''}
    ${damageHtml(r)}
    <div class="cs-alert-meta">${escHtml(r.from)} → ${escHtml(r.target || 'all')} · ${escHtml(fmtFull(r.utc))} UTC${r.acks?.length ? ` · ACK ${escHtml(r.acks.join(', '))}` : ''}${r.prepared ? ` · prepared ${escHtml(fmtFull(asOf(r)))}` : ''}</div>
    <div class="cs-alert-nav">
      <button type="button" class="cs-glass" data-act="prev" ${index >= list.length - 1 ? 'disabled' : ''} aria-label="Older alert">&#9664; Older</button>
      <button type="button" class="cs-glass" data-act="next" ${index === 0 ? 'disabled' : ''} aria-label="Newer alert">Newer &#9654;</button>
      <span class="cs-spacer"></span>
      ${r.grid ? '<button type="button" class="cs-glass" data-act="map">Show on Map</button>' : ''}
      ${isDraft(r) ? '<button type="button" class="cs-glass" data-act="edit" title="Reopen this saved draft to change or transmit it">Edit / Send</button>' : ''}
      ${askButtons(r).map(b => `<button type="button" class="cs-glass" data-act="${b.id}" ${b.disabled ? 'disabled' : ''} title="${escHtml(b.title)}">${b.label}</button>`).join('')}
      ${r.form && canAcknowledge(r) ? `<button type="button" class="cs-glass" data-act="ack" title="Send ${escHtml(r.from)} ACK F!${escHtml(r.form)}">Acknowledge</button>` : ''}
      <button type="button" class="cs-glass cs-glass-red" data-act="delete">Delete</button>
      <button type="button" class="cs-glass" data-act="close">Close</button>
    </div>`;
  box.classList.remove('hidden');
}

/** Open the alert viewer on the newest alert. */
export function showAlerts() {
  refreshList();
  index = 0;
  open = true;
  render();
  return list.length;
}

export function initAlerts() {
  el().addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'prev') index = Math.min(list.length - 1, index + 1);
    if (act === 'next') index = Math.max(0, index - 1);
    if (act === 'close') open = false;
    if (act === 'map') { const p = gridToLatLon(list[index].grid); if (p) map.setView([p.lat, p.lon], Math.max(map.getZoom(), 6)); return; }
    if (act === 'ack') {
      const blocker = transmitBlocker();
      if (blocker) toast(blocker, 'warn');
      else await confirmAndAcknowledge(list[index]).catch(err => toast(err.message, 'warn'));
      return;
    }
    const ask = askButtons(list[index]).find(b => b.id === act);
    if (ask) { await ask.action().catch(err => toast(err.message, 'warn')); return; }
    if (act === 'edit') { openDraft(list[index]); return; }
    if (act === 'delete') {
      const r = list[index];
      if (r && await confirmDialog({ title: 'Delete alert', html: '<p>Delete this alert from the map?</p>', yes: 'Delete', yesColor: 'red' })) {
        await request({ type: 'CS_DELETE', id: r.id }).catch(() => {});
      }
      return;
    }
    render();
  });

  on('reset', () => { refreshList(); render(); });
  on('remove', () => { refreshList(); render(); });
  on('settings', () => { refreshList(); render(); });
  on('record', ({ record, isNew }) => {
    if (record.kind !== 'alert') return;
    refreshList();
    // A new alert that passes the filters pops up immediately.
    if (isNew && list.some(r => r.id === record.id)) {
      index = list.findIndex(r => r.id === record.id);
      open = true;
      if (record.source === 'rf') playSound('alert');
    }
    render();
  });
  refreshList();
}

export const alertCount = () => { refreshList(); return list.length; };
