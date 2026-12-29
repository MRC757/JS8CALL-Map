// What the status board shows, worked out from the records (no page access, so it can be tested in Node).

import { cs, baseCall, STATUS_LABELS, STATUS_NAMES, INCIDENT_TYPES, asOf, lines, fmtShort } from './js8stat.js';

const SUMMARY_MAX = 10;   // stations with problems written out in the summary

/**
 * One row per station that reported in the period. A station may send several
 * kinds of report that each cover only some conditions, so each condition shows
 * the newest report that gives a value for it.
 */
export function boardFor({ hours = 24, group = '', now = Date.now(), records = cs.records.values() } = {}) {
  const stations = new Map();
  const recent = [...records]
    .filter(r => (r.kind === 'statrep' || r.kind === 'incident') && r.source !== 'saved' &&
                 r.utc >= now - hours * 3600_000 && (!group || r.target === group))
    .sort((a, b) => asOf(b) - asOf(a) || b.utc - a.utc);

  for (const r of recent) {                                  // newest information first
    // Reports whose sender JS8CALL missed can't be assumed to be one station.
    const key = r.from === 'UNKNOWN' ? `UNKNOWN ${r.id}` : baseCall(r.from);
    let s = stations.get(key);
    if (!s) stations.set(key, s = { call: r.from, grid: '', status: Array(12).fill('4'), reports: [], incidents: [], flags: null });
    s.reports.push(r);
    s.grid ||= r.grid || '';
    if (r.kind === 'incident') { s.incidents.push(r); continue; }
    [...(r.status || '')].forEach((v, i) => { if (s.status[i] === '4' && v !== '4') s.status[i] = v; });
    if (r.form === '104') s.flags ||= r.flags || [];         // only the newest F!104 says what is active
  }

  const rows = [...stations.values()].map(s => {
    const worst = s.incidents.length || s.status.includes('3') ? 3 : s.flags?.length || s.status.includes('2') ? 2
      : s.status.includes('1') ? 1 : 0;
    return { ...s, flags: s.flags || [], worst, problem: worst >= 2 };
  });
  return rows.sort((a, b) => b.worst - a.worst || asOf(b.reports[0]) - asOf(a.reports[0]));
}

/** What is wrong at a station: [{ v: colour value, text }], worst first. */
export function problemsOf(s) {
  const conditions = s.status.map((v, i) => ({ v, text: i ? STATUS_LABELS[i] : 'Overall' }))
    .filter(p => p.v === '2' || p.v === '3').sort((a, b) => b.v - a.v);
  return [
    ...s.incidents.map(r => ({ v: r.type, text: `${INCIDENT_TYPES[r.type]}: ${lines(r.remarks).filter(Boolean).join(' ')}` })),
    ...conditions,
    ...s.flags.map(text => ({ v: '', text })),
  ];
}

/** Plain text (capitals, no symbols JS8 can't send) for reading out or passing on. */
export function summaryText(rows, { hours, group = '', now = Date.now() }) {
  const count = v => rows.filter(s => s.status[0] === v).length;
  const bad = rows.filter(s => s.problem);
  const out = [
    `STATUS SUMMARY ${fmtShort(now).replace(/\s+/, ' ')} UTC, LAST ${hours} HOURS${group ? `, ${group}` : ''}`,
    `STATIONS REPORTING: ${rows.length}. OVERALL: ${count('1')} GREEN, ${count('2')} YELLOW, ${count('3')} RED, ${count('4')} UNKNOWN.`,
    `STATIONS WITH PROBLEMS: ${bad.length || 'NONE'}`,
  ];
  for (const s of bad.slice(0, SUMMARY_MAX)) {
    const what = problemsOf(s).map(p => (p.v === '2' || p.v === '3' ? `${p.text} ${STATUS_NAMES[p.v]}` : p.text)).join(', ');
    out.push(`${s.call}${s.grid ? ` ${s.grid}` : ''} (${fmtShort(asOf(s.reports[0])).replace(/\s+/, ' ')}): ${what}`);
  }
  if (bad.length > SUMMARY_MAX) out.push(`AND ${bad.length - SUMMARY_MAX} MORE`);
  return out.join('\n').toUpperCase();
}
