import type { LeaveRegisterRow, RegisterRow } from './models';
import { ACTIVITY } from './models';

export type Cell = { code: string; title: string; verified: boolean; flagged: boolean; activity: string };
export type RegLearner = { id: string; name: string; cells: Record<string, Cell[]>; present: number; absent: number; leave: number };
export type Register = { dates: string[]; dateActivity: Record<string, string>; learners: RegLearner[]; unverified: number; pending: number };

/** Pivot register_rows() into a learners x days grid with codes P / LT / A / L (or the leave code, e.g. ML). */
export function buildRegister(rows: RegisterRow[], leave: LeaveRegisterRow[]): Register {
  const dates = [...new Set(rows.map((r) => r.session_date))].sort();
  const dateActivity: Record<string, string> = {};
  const byLearner = new Map<string, RegLearner>();
  let unverified = 0; let pending = 0;

  for (const r of rows) {
    dateActivity[r.session_date] = ACTIVITY[r.activity_type]?.short ?? 'OT';
    let l = byLearner.get(r.learner_id);
    if (!l) { l = { id: r.learner_id, name: r.full_name ?? 'Unknown', cells: {}, present: 0, absent: 0, leave: 0 }; byLearner.set(r.learner_id, l); }
    let code = '·';
    if (r.status === 'present') { code = 'P'; l.present++; }
    else if (r.status === 'late') { code = 'LT'; l.present++; }
    else if (r.status === 'absent') { code = 'A'; l.absent++; }
    else if (r.status === 'on_leave') {
      const lv = leave.find((x) => x.learner_id === r.learner_id && r.session_date >= x.starts_on && r.session_date <= x.ends_on);
      code = lv?.code ?? 'L'; l.leave++;
    } else pending++;
    if (r.status && !r.verified) unverified++;
    const flagged = !!r.verification_method_used && !['geofence', 'placement_site', 'system'].includes(r.verification_method_used);
    (l.cells[r.session_date] ??= []).push({ code, title: r.title, verified: r.verified, flagged, activity: r.activity_type });
  }
  return { dates, dateActivity, learners: [...byLearner.values()].sort((a, b) => a.name.localeCompare(b.name)), unverified, pending };
}

const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

/** CSV that opens cleanly in Excel. A DRAFT banner row is added unless the period is signed off. */
export function registerCsv(reg: Register, meta: { cohort: string; from: string; to: string; signed: boolean }): string {
  const lines: string[] = [];
  lines.push([esc('Forvis Mazars attendance register'), esc(meta.cohort), esc(`${meta.from} to ${meta.to}`), esc(meta.signed ? 'SIGNED OFF' : 'DRAFT - NOT SIGNED OFF')].join(','));
  lines.push([esc('Learner'), ...reg.dates.map((d) => esc(`${d} (${reg.dateActivity[d]})`)), esc('Present'), esc('Absent'), esc('Leave')].join(','));
  for (const l of reg.learners) {
    lines.push([esc(l.name), ...reg.dates.map((d) => esc((l.cells[d] ?? []).map((c) => c.code + (c.flagged ? '*' : '')).join('/'))), l.present, l.absent, l.leave].join(','));
  }
  lines.push(esc('Codes: P present, LT late, A absent, L leave, ML maternity/extended leave, * = verified by evidence/manual (not GPS)'));
  return '\uFEFF' + lines.join('\r\n');
}
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const downloadText = (filename: string, text: string, mime = 'text/csv;charset=utf-8') => downloadBlob(filename, new Blob([text], { type: mime }));
