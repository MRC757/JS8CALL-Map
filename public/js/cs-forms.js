// JS8Stat transmit forms: Status Report, Alert, Message, Incident and the numbered F! forms.
// Every form offers "Save Only" and "Transmit"; Transmit always shows the exact
// text and asks the operator to confirm before anything is sent.

import { state } from './state.js';
import { escHtml } from './util.js';
import {
  STATUS_FIELDS, STATUS_LABELS, SCOPES, INCIDENT_TYPES, ALERT_COLORS, SPEEDS, LIMITS,
  settings, saveSettings, groupList, timeId, transmitBlocker,
  cs, isMe, openDialog, request, confirmAndSend, toast, fmtAirtime, LONG_AIRTIME_S,
} from './js8stat.js';
import { targetField, wireTarget } from './cs-target.js';
import { F505_SECTIONS, F505_ANSWERS } from './f505.js';
import { FORM_QUESTIONS } from './mcforms.js';

const opts = (pairs, selected = '') =>
  pairs.map(([v, l]) => `<option value="${escHtml(v)}"${String(v) === String(selected) ? ' selected' : ''}>${escHtml(l)}</option>`).join('');

function defaultTarget() {
  return settings.lastTarget || groupList()[0] || '';
}

function speedField() {
  return `<label class="cs-field"><span>Speed</span><select name="speed">${opts(SPEEDS, settings.speed)}</select></label>`;
}

function counter(el, max, display) {
  const update = () => {
    const n = el.value.replace(/\r?\n/g, '||').length;
    display.textContent = `${n} of ${max}`;
    display.classList.toggle('cs-over', n > max);
  };
  el.addEventListener('input', update);
  update();
}

/**
 * Footer buttons shared by every form. `collect` reads the form and returns its
 * data; `afterSend` is called with it once the form has been transmitted.
 */
function formButtons(form, collect, afterSend) {
  const blocker = transmitBlocker();
  return [
    { label: 'Cancel', color: 'gray' },
    { label: 'Save Only', color: 'cyan', action: async () => {
      await request({ type: 'CS_SUBMIT', action: 'save', form, data: collect() });
      toast('Saved (not transmitted)');
    } },
    { label: 'Transmit', color: 'blue', id: 'tx', disabled: !!blocker, title: blocker, action: async () => {
      const data = collect();
      const res = await confirmAndSend(form, data);
      if (!res) return false;   // operator cancelled: keep the form open
      afterSend?.(data);
    } },
  ];
}

function remember(data) {
  const target = data.target.trim().toUpperCase();
  const valid = /^@[A-Z0-9]{2,12}$/.test(target) || looksLikeCall(target);
  const recentTargets = valid ? [target, ...settings.recentTargets.filter(t => t !== target)].slice(0, 10) : settings.recentTargets;
  saveSettings({ recentTargets, lastTarget: data.target || settings.lastTarget, speed: data.speed ?? settings.speed });
}

const val = (root, name) => root.querySelector(`[name="${name}"]`)?.value ?? '';

// ─── Status Report ────────────────────────────────────────────────────────────

const STATUS_OPTIONS = [['', ''], ['1', 'Green'], ['2', 'Yellow'], ['3', 'Red'], ['4', 'Unknown']];
const SEVERITY = { 3: 3, 2: 2, 4: 1, 1: 0 };   // worst first, for the automatic Map Pin

export function openStatRepForm(prefill = {}) {
  const me = state.myStation;
  const srId = prefill.id || timeId();
  const statusCells = STATUS_FIELDS.map((k, i) => `
      <label class="cs-status-cell"><span>${STATUS_LABELS[i]}</span>
        <select name="st-${k}" data-field="${k}" class="cs-status-select">${opts(STATUS_OPTIONS, prefill.status?.[k] || '')}</select>
      </label>`).join('');

  const dlg = openDialog({
    title: prefill.replaceId ? `Status Report — draft ${srId}` : 'Status Report',
    width: 720,
    body: `
      <div class="cs-form-row">
        ${targetField(prefill.target ?? defaultTarget())}
        <label class="cs-field"><span>From</span><input value="${escHtml(me.callsign || '—')}" readonly></label>
        <label class="cs-field"><span>Grid</span><input name="grid" value="${escHtml(prefill.grid || me.grid || '')}"
               maxlength="8" class="cs-upper" spellcheck="false"></label>
        <label class="cs-field"><span>Scope</span><select name="scope">${opts(Object.entries(SCOPES).filter(([c]) => c !== '5'), prefill.scope || '1')}</select></label>
        <label class="cs-field cs-field-narrow"><span>ID</span><input name="srId" value="${srId}" readonly></label>
        ${speedField()}
      </div>
      <div class="cs-status-grid">${statusCells}</div>
      <div class="cs-form-actions">
        <button type="button" class="cs-btn cs-btn-green cs-btn-small" data-act="all-green">All Green</button>
        <button type="button" class="cs-btn cs-btn-gray cs-btn-small" data-act="all-unknown">All Unknown</button>
        <span class="cs-hint">Map Pin follows the worst condition unless you set it yourself.</span>
      </div>
      <label class="cs-field cs-field-wide"><span>Remarks <em class="cs-counter"></em></span>
        <textarea name="remarks" rows="3" maxlength="600" spellcheck="true"
                  placeholder="Optional. Commas are not allowed (they separate fields).">${escHtml(prefill.remarks || '')}</textarea>
      </label>`,
    buttons: formButtons('statrep', () => collect(), null),
  });
  const root = dlg.body;
  wireTarget(root);
  liveAirtime(dlg, 'statrep', () => collect(true));
  const selects = [...root.querySelectorAll('.cs-status-select')];
  const mapSel = root.querySelector('[data-field="map"]');
  const worstOfOthers = () => {
    const vals = selects.filter(s => s !== mapSel).map(s => s.value).filter(Boolean);
    return vals.length ? vals.reduce((w, v) => (SEVERITY[v] > SEVERITY[w] ? v : w), vals[0]) : '';
  };
  // A prefilled Map Pin counts as set by hand only if it differs from what the
  // automatic rule would choose (so a reopened draft keeps following its conditions).
  let mapPinManual = !!prefill.status?.map && prefill.status.map !== worstOfOthers();

  const paint = sel => { sel.dataset.value = sel.value; };
  const autoMapPin = () => {
    if (mapPinManual) return;
    const worst = worstOfOthers();
    if (!worst) return;
    mapSel.value = worst;
    paint(mapSel);
  };
  selects.forEach(s => {
    paint(s);
    s.addEventListener('change', () => {
      if (s === mapSel) mapPinManual = !!s.value;
      paint(s);
      autoMapPin();
    });
  });
  const setAll = v => { selects.forEach(s => { s.value = v; paint(s); }); mapPinManual = false; };
  root.querySelector('[data-act="all-green"]').addEventListener('click', () => setAll('1'));
  root.querySelector('[data-act="all-unknown"]').addEventListener('click', () => setAll('4'));
  counter(root.querySelector('[name="remarks"]'), LIMITS.remarks, root.querySelector('.cs-counter'));

  function collect(quiet) {
    const data = {
      target: val(root, 'target'), grid: val(root, 'grid'), scope: val(root, 'scope'),
      srId, speed: val(root, 'speed'), remarks: val(root, 'remarks'),
      status: Object.fromEntries(selects.map(s => [s.dataset.field, s.value])),
    };
    if (prefill.replaceId) data.replaceId = prefill.replaceId;
    if (!quiet) remember(data);
    return data;
  }
  return dlg;
}

// ─── Alert ────────────────────────────────────────────────────────────────────

export function openAlertForm(prefill = {}) {
  const alertId = prefill.id || timeId();
  const dlg = openDialog({
    title: prefill.replaceId ? `Group Alert — draft ${alertId}` : 'Group Alert',
    width: 560,
    body: `
      <div class="cs-form-row">
        ${targetField(prefill.target ?? defaultTarget())}
        <label class="cs-field"><span>Colour</span>
          <select name="color" class="cs-alert-color">${opts(Object.entries(ALERT_COLORS).map(([v, [n]]) => [v, n]), prefill.color || '1')}</select>
        </label>
        ${speedField()}
      </div>
      <label class="cs-field cs-field-wide"><span>Title <em class="cs-counter" data-for="title"></em></span>
        <input name="title" maxlength="${LIMITS.alertTitle}" value="${escHtml(prefill.title || '')}" class="cs-upper"></label>
      <label class="cs-field cs-field-wide"><span>Message <em class="cs-counter" data-for="message"></em></span>
        <textarea name="message" rows="4" maxlength="${LIMITS.alertMessage + 20}">${escHtml(prefill.message || '')}</textarea></label>`,
    buttons: formButtons('alert', () => collect(), null),
  });
  const root = dlg.body;
  wireTarget(root);
  liveAirtime(dlg, 'alert', () => collect(true));
  const colorSel = root.querySelector('[name="color"]');
  const paint = () => { colorSel.dataset.value = colorSel.value; };
  colorSel.addEventListener('change', paint);
  paint();
  counter(root.querySelector('[name="title"]'), LIMITS.alertTitle, root.querySelector('[data-for="title"]'));
  counter(root.querySelector('[name="message"]'), LIMITS.alertMessage, root.querySelector('[data-for="message"]'));
  function collect(quiet) {
    const data = { target: val(root, 'target'), color: val(root, 'color'), title: val(root, 'title'),
                   message: val(root, 'message'), alertId, speed: val(root, 'speed') };
    if (prefill.replaceId) data.replaceId = prefill.replaceId;
    if (!quiet) remember(data);
    return data;
  }
  return dlg;
}

// ─── Message ──────────────────────────────────────────────────────────────────

export function openMessageForm(prefill = {}) {
  const msgId = prefill.id || timeId();
  const dlg = openDialog({
    title: prefill.replaceId ? `Group Message — draft ${msgId}` : 'Group Message',
    width: 560,
    body: `
      <div class="cs-form-row">${targetField(prefill.target ?? defaultTarget())}${speedField()}</div>
      <div class="cs-route" hidden>
        <label class="cs-field cs-field-wide"><span>Route</span>
          <select name="relay"><option value="">Direct</option>${prefill.relay
            ? `<option value="${escHtml(prefill.relay)}" selected>via ${escHtml(prefill.relay)}</option>` : ''}</select></label>
        <p class="cs-route-hint cs-hint"></p>
      </div>
      <label class="cs-field cs-field-wide"><span>Message <em class="cs-counter"></em></span>
        <textarea name="text" rows="5" maxlength="${LIMITS.message + 20}">${escHtml(prefill.text || '')}</textarea></label>`,
    buttons: formButtons('message', () => collect(), null),
  });
  const root = dlg.body;
  wireTarget(root);
  liveAirtime(dlg, 'message', () => collect(true));
  routePicker(root, prefill.relay);
  counter(root.querySelector('[name="text"]'), LIMITS.message, root.querySelector('.cs-counter'));
  function collect(quiet) {
    const data = { target: val(root, 'target'), text: val(root, 'text'), msgId, speed: val(root, 'speed'),
                   relay: root.querySelector('.cs-route').hidden ? '' : val(root, 'relay') };
    if (prefill.replaceId) data.replaceId = prefill.replaceId;
    if (!quiet) remember(data);
    return data;
  }
  return dlg;
}

// ─── Incident ─────────────────────────────────────────────────────────────────

export function openIncidentForm(prefill = {}) {
  const srId = prefill.id || timeId();
  const dlg = openDialog({
    title: prefill.replaceId ? `Group Incident — draft ${srId}` : 'Group Incident',
    width: 600,
    body: `
      <div class="cs-form-row">
        ${targetField(prefill.target ?? defaultTarget())}
        <label class="cs-field"><span>Type</span>
          <select name="type" class="cs-incident-type">${opts(Object.entries(INCIDENT_TYPES), prefill.type || '6')}</select></label>
        <label class="cs-field"><span>Grid</span><input name="grid" value="${escHtml(prefill.grid || state.myStation.grid || '')}"
               maxlength="8" class="cs-upper" spellcheck="false"></label>
        <label class="cs-field"><span>Pin to map</span><select name="pinned">${opts([['1', 'Yes'], ['0', 'No']], prefill.pinned === false ? '0' : '1')}</select></label>
        ${speedField()}
      </div>
      <label class="cs-field cs-field-wide"><span>Message <em class="cs-counter"></em></span>
        <textarea name="remarks" rows="4" maxlength="${LIMITS.incident + 20}"
                  placeholder="What happened, where. Commas are not allowed.">${escHtml(prefill.remarks || '')}</textarea></label>`,
    buttons: formButtons('incident', () => collect(), null),
  });
  const root = dlg.body;
  wireTarget(root);
  liveAirtime(dlg, 'incident', () => collect(true));
  const typeSel = root.querySelector('[name="type"]');
  const paint = () => { typeSel.dataset.value = typeSel.value; };
  typeSel.addEventListener('change', paint);
  paint();
  counter(root.querySelector('[name="remarks"]'), LIMITS.incident, root.querySelector('.cs-counter'));
  function collect(quiet) {
    const data = { target: val(root, 'target'), type: val(root, 'type'), grid: val(root, 'grid'),
                   pinned: val(root, 'pinned') === '1', remarks: val(root, 'remarks'), srId, speed: val(root, 'speed') };
    if (prefill.replaceId) data.replaceId = prefill.replaceId;
    if (!quiet) remember(data);
    return data;
  }
  return dlg;
}

// ─── Numbered forms: F!104, F!304, F!305, F!306 and F!505 ─────────────────────

/**
 * The parts these forms share: addressing, where the report is for, and a comment.
 * `area` is for forms about somewhere else (F!305): a described area, not our own.
 * `available(data)` lists the forms to offer once this one has been sent.
 */
function openNumberedForm(form, title, prefill, { width, place = false, area = false, body, answers, wire = () => {}, available }) {
  const dlg = openDialog({
    title: prefill.replaceId ? `${title} — draft` : title,
    width,
    body: `
      <div class="cs-form-row">
        ${targetField(prefill.target ?? defaultTarget())}
        <label class="cs-field"><span>${area ? 'Affected grid' : 'Grid'}</span><input name="grid" value="${escHtml(prefill.grid ?? (area ? '' : state.myStation.grid || ''))}"
               maxlength="8" class="cs-upper" spellcheck="false"${area ? ' placeholder="Optional"' : ''}></label>
        ${area ? `<label class="cs-field"><span>Affected area</span><input name="place" value="${escHtml(prefill.place || '')}"
               maxlength="${LIMITS.place}" class="cs-upper" placeholder="VA, USA, SE REGION"></label>`
        : `<label class="cs-field cs-field-narrow"><span>State</span><input name="state" value="${escHtml(prefill.state ?? settings.formState)}"
               maxlength="2" class="cs-upper" spellcheck="false" placeholder="VA"></label>`}
        ${place ? `<label class="cs-field"><span>City or county</span><input name="place" value="${escHtml(prefill.place ?? settings.formPlace)}"
               maxlength="${LIMITS.place}" class="cs-upper" placeholder="Optional"></label>` : ''}
        ${speedField()}
      </div>
      ${body}
      <label class="cs-field cs-field-wide"><span>${area ? 'Additional information' : 'Comment'} <em class="cs-counter"></em></span>
        <input name="comment" value="${escHtml(prefill.comment || '')}" maxlength="${LIMITS.comment}" class="cs-upper" placeholder="Optional"></label>
      <label class="cs-check"><input type="checkbox" name="asMsg"${prefill.asMsg ? ' checked' : ''}> Send as MSG
        <span class="cs-hint">Stations that get it store it in their JS8CALL inbox and may ACK it.</span></label>`,
    buttons: formButtons(form, () => collect(), data => offerForms(available?.(data) || prefill.alsoOffer || [], data)),
  });
  const root = dlg.body;
  wireTarget(root);
  liveAirtime(dlg, form, () => collect(true));
  counter(root.querySelector('[name="comment"]'), LIMITS.comment, root.querySelector('.cs-counter'));
  wire(root);
  function collect(quiet) {
    // `prepared` is fixed here, so the text confirmed is exactly the text sent.
    const data = { target: val(root, 'target'), grid: val(root, 'grid'), comment: val(root, 'comment'),
                   answers: answers(root), speed: val(root, 'speed'), prepared: Date.now(),
                   asMsg: root.querySelector('[name="asMsg"]').checked };
    if (area) data.title = val(root, 'title'); else data.state = val(root, 'state');
    if (place || area) data.place = val(root, 'place');
    if (prefill.replaceId) data.replaceId = prefill.replaceId;
    if (!quiet) {
      remember(data);
      if (!area) saveSettings({ formState: data.state.toUpperCase(), ...(place && { formPlace: data.place.toUpperCase() }) });
    }
    return data;
  }
  return dlg;
}

/** One drop-down per question, blank until answered. */
const questionFields = (form, answers = '') => FORM_QUESTIONS[form].map(([label, list], i) => `
      <label class="cs-field cs-field-wide"><span>${escHtml(label)}</span>
        <select data-q="${i}">${opts([['', ''], ...list.map(([code, text]) => [code, `${code}: ${text}`])], answers[i] ?? '')}</select></label>`).join('');

const questionAnswers = root => [...root.querySelectorAll('[data-q]')].map(s => s.value || ' ').join('');

/** Colour an answer's drop-down like the status cell it becomes. */
function paintAnswers(selects, colorOf) {
  const paint = s => { s.dataset.value = colorOf(s.value) || ''; };
  selects.forEach(s => { paint(s); s.addEventListener('change', () => paint(s)); });
  return () => selects.forEach(paint);
}

export function openF104Form(prefill = {}) {
  const a = prefill.answers || ' 00';
  const names = ['overall', 'report', 'alert'];
  const choices = [
    ['Overall condition', [['', ''], ['1', 'Green: all operations normal, nothing significant to report'],
      ['2', 'Yellow: under control, but degraded now or expected to be'], ['3', 'Red: significant current problems']]],
    ['Other report available from you', [['0', 'None'], ['E', 'Situation report (F!304)'], ['P', 'Power stability report (F!306)']]],
    ['Alert report available from you', [['0', 'None'], ['E', 'Awareness/alert report (F!305)']]],
  ];
  return openNumberedForm('f104', 'F!104 Situation Report', prefill, {
    width: 640,
    available: data => [data.answers[1] === 'E' && '304', data.answers[1] === 'P' && '306', data.answers[2] === 'E' && '305'].filter(Boolean),
    body: choices.map(([label, list], i) => `
      <label class="cs-field cs-field-wide"><span>${label}</span>
        <select name="${names[i]}"${i ? '' : ' class="cs-status-select"'}>${opts(list, a[i].trim())}</select></label>`).join(''),
    answers: root => names.map(n => val(root, n)).join(''),
    wire: root => paintAnswers([root.querySelector('[name="overall"]')], v => v),
  });
}

export function openF304Form(prefill = {}) {
  return openNumberedForm('f304', 'F!304 Individual Situation Report', prefill, {
    width: 720,
    body: `
      <div class="cs-form-actions">
        <button type="button" class="cs-btn cs-btn-green cs-btn-small" data-act="all-yes">All Working</button>
        <span class="cs-hint">Fill every answer, then change the ones that differ.</span>
      </div>
      <div class="cs-questions">${questionFields('304', prefill.answers)}</div>`,
    answers: questionAnswers,
    wire: root => root.querySelector('[data-act="all-yes"]').addEventListener('click',
      () => root.querySelectorAll('[data-q]').forEach(s => { s.value = '1'; })),
  });
}

export function openF305Form(prefill = {}) {
  return openNumberedForm('f305', 'F!305 Awareness/Alert Report', prefill, {
    width: 720,
    area: true,
    body: `
      <label class="cs-field cs-field-wide"><span>Brief description of event or situation</span>
        <input name="title" value="${escHtml(prefill.title || '')}" maxlength="${LIMITS.describe}" class="cs-upper"></label>
      ${questionFields('305', prefill.answers)}`,
    answers: questionAnswers,
  });
}

export function openF306Form(prefill = {}) {
  return openNumberedForm('f306', 'F!306 Power Stability Report', prefill, {
    width: 720,
    place: true,
    body: questionFields('306', prefill.answers),
    answers: questionAnswers,
  });
}

export function openF505Form(prefill = {}) {
  let q = 0;
  const sections = F505_SECTIONS.map(([section, questions]) => `
    <fieldset><legend>${section}</legend>${questions.map(([label, texts]) => {
      const list = [['', ''], ...texts.map((t, i) => [String(3 - i), `${3 - i}: ${t}`]), ['X', 'X: Unknown or not applicable']];
      const n = q++;
      return `<label><span>${label}</span><select class="cs-status-select" data-q="${n}">${opts(list, prefill.answers?.[n] ?? '')}</select></label>`;
    }).join('')}</fieldset>`).join('');
  return openNumberedForm('f505', 'F!505 Area Assessment', prefill, {
    width: 980,
    place: true,
    body: `
      <div class="cs-form-actions">
        <button type="button" class="cs-btn cs-btn-green cs-btn-small" data-act="all-3">All Normal</button>
        <button type="button" class="cs-btn cs-btn-gray cs-btn-small" data-act="all-X">All Unknown</button>
        <span class="cs-hint">Fill every answer, then change the ones that differ. 3 is best, 0 is worst.</span>
      </div>
      <div class="cs-f505">${sections}</div>`,
    answers: root => [...root.querySelectorAll('[data-q]')].map(s => s.value || ' ').join(''),
    wire: root => {
      const selects = [...root.querySelectorAll('[data-q]')];
      const repaint = paintAnswers(selects, v => F505_ANSWERS[v]?.[1]);
      for (const v of ['3', 'X']) {
        root.querySelector(`[data-act="all-${v}"]`).addEventListener('click', () => { selects.forEach(s => { s.value = v; }); repaint(); });
      }
    },
  });
}

const NUMBERED_FORMS = {
  104: [openF104Form, 'F!104 Situation Report'],
  304: [openF304Form, 'F!304 Individual Situation Report'],
  305: [openF305Form, 'F!305 Awareness/Alert Report'],
  306: [openF306Form, 'F!306 Power Stability Report'],
  505: [openF505Form, 'F!505 Area Assessment'],
};

/** Each numbered form as [number, title]. */
export const FORM_TITLES = Object.entries(NUMBERED_FORMS).map(([number, [, title]]) => [number, title]);

/** The fields to fill a numbered form with from a record of it. */
const formFields = r => ({ grid: r.grid, state: r.state, place: r.place, title: r.title, answers: r.answers,
  comment: r.kind === 'alert' ? unbreak(r.message).replace(/\n/g, ' ') : r.comment });

/** After an F!104 says other reports are available, offer to fill them in. Nothing is sent by this. */
function offerForms(forms, { target }) {
  if (!forms.length) return;
  openDialog({
    title: 'Send the report itself?',
    width: 520,
    body: `<p>Your F!104 says ${forms.length > 1 ? 'these reports are' : 'this report is'} available from you:
        <b>${forms.map(f => NUMBERED_FORMS[f][1]).join('</b> and <b>')}</b>.</p>
      <p class="cs-hint">You can send it now, or wait to be asked. A station that asks (${forms.map(f => `E? F!${f}`).join(', ')}) appears in Messages;
        this program never answers by itself.</p>`,
    buttons: [
      { label: 'Not Now', color: 'gray' },
      ...forms.map(f => ({ label: `Open F!${f}`, color: 'blue', id: `open-${f}`,
        action: () => { openMine(f, target, forms.filter(x => x !== f)); } })),
    ],
  });
}

/** Can we answer a request for this form? */
export const canOpenForm = form => !!NUMBERED_FORMS[form];

/** Open a numbered form for `target`, starting from the last one we made, if any is kept. */
export function openMine(form, target, alsoOffer = []) {
  const last = [...cs.records.values()].filter(r => r.form === form && isMe(r.from)).sort((a, b) => b.utc - a.utc)[0];
  return NUMBERED_FORMS[form][0]({ ...(last && formFields(last)), ...(isDraft(last) && { replaceId: last.id, asMsg: last.asMsg }), target, alsoOffer });
}

// ─── Reopening saved drafts ───────────────────────────────────────────────────

/** Saved (not yet transmitted) records can be reopened, edited and sent. */
export const isDraft = rec => rec && rec.source === 'saved';

const unbreak = t => String(t || '').split('||').map(l => l.trim()).join('\n');

/**
 * Reopen a saved record in its form with every field filled in and its
 * original ID kept. Saving or sending from that form replaces the draft.
 */
export function openDraft(rec) {
  if (!isDraft(rec)) return null;
  const base = { target: rec.target, replaceId: rec.id };
  if (NUMBERED_FORMS[rec.form]) return NUMBERED_FORMS[rec.form][0]({ ...base, ...formFields(rec), asMsg: rec.asMsg });
  switch (rec.kind) {
    case 'statrep':
      return openStatRepForm({ ...base, id: rec.srId, grid: rec.grid, scope: rec.scope, remarks: unbreak(rec.remarks),
        status: Object.fromEntries(STATUS_FIELDS.map((k, i) => [k, rec.status?.[i] || ''])) });
    case 'incident':
      return openIncidentForm({ ...base, id: rec.srId, grid: rec.grid, type: rec.type, pinned: !!rec.pinned,
        remarks: unbreak(rec.remarks) });
    case 'alert':
      return openAlertForm({ ...base, id: rec.alertId, color: rec.color, title: rec.title, message: unbreak(rec.message) });
    case 'message':
      return openMessageForm({ ...base, id: rec.msgId, text: unbreak(rec.text), relay: rec.relay || '' });
  }
  return null;
}

// ─── Live airtime ─────────────────────────────────────────────────────────────

/**
 * Show, under a form, how long the transmission will take. Uses the server's
 * preview, so the estimate is for the exact text that would be sent.
 */
function liveAirtime(dlg, form, collect) {
  const line = document.createElement('p');
  line.className = 'cs-airtime';
  line.setAttribute('aria-live', 'polite');
  dlg.body.append(line);
  let timer = null, seq = 0;
  const update = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const { airtime } = await request({ type: 'CS_SUBMIT', action: 'preview', form, data: collect() });
        if (mine !== seq) return;
        const long = airtime.seconds > LONG_AIRTIME_S;
        line.textContent = fmtAirtime(airtime) + (long ? ' — long; consider shortening it' : '');
        line.classList.toggle('cs-airtime-long', long);
        line.classList.remove('cs-airtime-pending');
      } catch (err) {
        if (mine !== seq) return;
        line.textContent = `Airtime: ${err.message}`;      // e.g. "Enter a message"
        line.classList.add('cs-airtime-pending');
        line.classList.remove('cs-airtime-long');
      }
    }, 350);
  };
  dlg.body.addEventListener('input', update);
  dlg.body.addEventListener('change', update);
  dlg.body.addEventListener('click', e => { if (e.target.closest('button')) update(); });
  update();
}

// ─── Relay routing ────────────────────────────────────────────────────────────

const looksLikeCall = t => /^[A-Z0-9/]{3,12}$/i.test(t) && /\d/.test(t) && /[A-Z]/i.test(t);

/**
 * Describe one hop of a path from `a` (receiver) to `b` (sender):
 *   dir 'hears' — `a` reported hearing `b` (the direction that matters);
 *   dir 'heard' — only the reverse is known: `b` decoded `a`.
 */
function linkText(l, a, b) {
  const snr = l.snr === null ? '' : `${l.snr > 0 ? '+' : ''}${l.snr} dB, `;
  return l.dir === 'hears' ? `${a} hears ${b} (${snr}${l.minutesAgo} min ago)`
                           : `${b} heard ${a} (${snr}${l.minutesAgo} min ago)`;
}

/**
 * For a message to a callsign, offer "Direct" or a relay through a station
 * that hears us and is heard by the recipient (from the SNR reports heard).
 */
function routePicker(root, initialRelay = '') {
  const box = root.querySelector('.cs-route');
  const sel = box.querySelector('select');
  const hint = box.querySelector('.cs-route-hint');
  let last = { target: '', routes: null }, timer = null;

  const describe = () => {
    const r = last.routes;
    if (!r) { hint.textContent = ''; return; }
    if (!sel.value) {
      const d = r.direct;
      if (d.targetHearsMe) {
        hint.textContent = `Direct: ${linkText(d.targetHearsMe, r.target, 'you')}.`;
        return;
      }
      // Hearing them doesn't prove they hear us, so a relay is still worth suggesting.
      const heard = d.iHearTarget ? `You hear ${r.target}, but there is no` : 'No';
      hint.textContent = `${heard} report of ${r.target} hearing you in the last 3 hours.` +
        (r.relays.length ? ` Suggested relay: ${r.relays[0].call}.` : ' No relay found; Direct is the only option.');
      return;
    }
    const x = r.relays.find(v => v.call === sel.value);
    hint.textContent = x ? `${linkText(x.toRelay, x.call, 'you')} · ${linkText(x.toTarget, r.target, x.call)}.`
      : `${sel.value} will pass the message on (no recent reports link it to both stations).`;
  };

  const refresh = async () => {
    const target = root.querySelector('[name="target"]').value.trim().toUpperCase();
    box.hidden = !looksLikeCall(target);
    if (box.hidden || target === last.target) { describe(); return; }
    last = { target, routes: null };
    try {
      const { routes } = await request({ type: 'CS_ROUTES', target });
      if (last.target !== target) return;
      last.routes = routes;
      const keep = sel.value || initialRelay;
      sel.innerHTML = `<option value="">Direct</option>` + routes.relays.map(x => `<option value="${escHtml(x.call)}">via ${escHtml(x.call)}</option>`).join('')
        + (keep && !routes.relays.some(x => x.call === keep) ? `<option value="${escHtml(keep)}">via ${escHtml(keep)}</option>` : '');
      sel.value = keep;
      initialRelay = '';
    } catch { /* server unreachable: keep Direct */ }
    describe();
  };

  root.querySelector('[name="target"]').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 300); });
  sel.addEventListener('change', describe);
  refresh();
}
