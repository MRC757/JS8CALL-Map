// The "To" field of the transmit forms: type a group or callsign, or pick one
// from a drop-down of recently used ones, JS8CALL's groups and stations heard.

import { stationData } from './state.js';
import { escHtml, timeAgo } from './util.js';
import { cs, settings, knownGroups, isMe, fmtSnr, request } from './js8stat.js';

let js8Groups = [];   // from JS8CALL's settings; kept between forms
let nextId = 1;

export function targetField(value) {
  const id = `cs-target-${nextId++}`;
  return `
    <div class="cs-field cs-target">
      <span><label for="${id}">To (group or callsign)</label></span>
      <div class="cs-combo">
        <input id="${id}" name="target" value="${escHtml(value)}" placeholder="@GROUP or CALLSIGN"
               autocomplete="off" spellcheck="false" maxlength="13" class="cs-upper"
               role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list">
        <button type="button" class="cs-combo-btn" tabindex="-1" aria-label="Show groups and callsigns"></button>
      </div>
      <div class="cs-combo-list" id="${id}-list" role="listbox" aria-label="Groups and callsigns" hidden></div>
    </div>`;
}

/** The drop-down's sections. Each target is listed once, in the first section it fits. */
export function targetChoices(groups = js8Groups) {
  const seen = new Set();
  const take = items => items.filter(({ call }) => {
    if (!call || isMe(call) || seen.has(call)) return false;
    seen.add(call);
    return true;
  });
  const used = [...cs.records.values()].filter(r => r.source !== 'rf').sort((a, b) => b.utc - a.utc).map(r => r.target);
  const heard = [...stationData.values()].filter(s => !s.homeOnly).sort((a, b) => (b.lastHeard || 0) - (a.lastHeard || 0));
  return [
    ['Recently used', take([...settings.recentTargets, ...used].map(call => ({ call }))).slice(0, 10)],
    ['Groups', take([...groups, ...knownGroups()].map(call => ({ call })))],
    ['Stations heard', take(heard.map(s => ({ call: s.callsign,
      note: [Number.isFinite(s.snr) ? `${fmtSnr(s.snr)} dB` : '', s.lastHeard ? timeAgo(s.lastHeard) : ''].filter(Boolean).join(' · ') })))],
  ].filter(([, items]) => items.length);
}

/** Make the drop-down of the "To" field inside `root` work. */
export function wireTarget(root) {
  const field = root.querySelector('.cs-target');
  const input = field.querySelector('input');
  const button = field.querySelector('button');
  const list  = field.querySelector('.cs-combo-list');
  let active = -1;
  const options = () => [...list.querySelectorAll('[role="option"]')];

  function setActive(i) {
    const all = options();
    active = all.length ? (i + all.length) % all.length : -1;
    all.forEach((o, n) => o.classList.toggle('active', n === active));
    if (active < 0) { input.removeAttribute('aria-activedescendant'); return; }
    input.setAttribute('aria-activedescendant', all[active].id);
    all[active].scrollIntoView({ block: 'nearest' });
  }

  function render(filter) {
    const current = input.value.trim().toUpperCase();
    let n = 0;
    list.innerHTML = targetChoices().map(([title, items]) => {
      const rows = items.filter(i => i.call.includes(filter)).map(i => `
        <div role="option" id="${list.id}-${n++}" data-call="${escHtml(i.call)}" aria-selected="${i.call === current}">
          <b>${escHtml(i.call)}</b><span>${escHtml(i.note || '')}</span></div>`).join('');
      return rows && `<div class="cs-combo-head" role="presentation">${title}</div>${rows}`;
    }).join('');
    active = -1;
    input.removeAttribute('aria-activedescendant');
    return n;
  }

  // Fixed position, so the dialog's scrolling body doesn't clip the list.
  function place() {
    const box = input.getBoundingClientRect();
    const below = innerHeight - box.bottom - 12, above = box.top - 12;
    const up = below < 180 && above > below;
    Object.assign(list.style, {
      left: `${box.left}px`, minWidth: `${box.width}px`, maxHeight: `${Math.min(320, up ? above : below)}px`,
      top: up ? 'auto' : `${box.bottom + 2}px`, bottom: up ? `${innerHeight - box.top + 2}px` : 'auto',
    });
  }

  // On window, so these run before the dialog's own Escape handler.
  const onKeyFirst = e => {
    if (!input.isConnected) { close(); return; }
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
  };
  const onPointer = e => { if (!field.contains(e.target)) close(); };
  const onScroll  = e => { if (!list.contains(e.target)) close(); };

  /** Open showing only choices containing `filter` ('' = all). */
  function open(filter = '') {
    if (!render(filter)) { close(); return; }
    place();
    if (!list.hidden) return;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    window.addEventListener('keydown', onKeyFirst, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
  }
  function close() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    window.removeEventListener('keydown', onKeyFirst, true);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', close);
  }
  function pick(option) {
    input.value = option.dataset.call;
    input.dispatchEvent(new Event('input', { bubbles: true }));   // airtime and relay suggestions follow it
    close();
    input.focus();
  }

  button.addEventListener('click', () => { list.hidden ? open() : close(); input.focus(); });
  input.addEventListener('click', () => { if (list.hidden) open(); });
  input.addEventListener('input', () => open(input.value.trim().toUpperCase()));
  input.addEventListener('blur', () => { if (!list.hidden) close(); });
  list.addEventListener('mousedown', e => e.preventDefault());   // keep the focus in the input
  list.addEventListener('click', e => { const o = e.target.closest('[role="option"]'); if (o) pick(o); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) open();
      setActive(e.key === 'ArrowDown' ? active + 1 : active < 0 ? -1 : active - 1);
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault();
      pick(options()[active]);
    }
  });

  // Read afresh for each form, so a group just added in JS8CALL shows up.
  request({ type: 'CS_JS8_GROUPS' }).then(res => {
    js8Groups = res.groups || [];
    if (!list.hidden && active < 0) open();
  }).catch(() => { /* older or unreachable server: other choices still work */ });
}
