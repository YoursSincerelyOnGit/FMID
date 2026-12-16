import type { LeaveRegisterRow, RegisterRow } from './models';
import { ACTIVITY } from './models';
import type { RegisterSession, Signed } from './registerData';
import { dateOf, timeOf } from './time';

export type Cell = { code: string; title: string; verified: boolean; flagged: boolean; activity: string };
export type RegLearner = { id: string; name: string; cells: Record<string, Cell[]>; present: number; absent: number; leave: number };
export type Register = { dates: string[]; dateActivity: Record<string, string>; learners: RegLearner[]; unverified: number; pending: number };

/** Pivot register_rows() into a learners x days grid with codes P / LT / A / L (or the leave code, e.g. ML). */
export function buildRegister(rows: RegisterRow[], leave: LeaveRegisterRow[], sessions: RegisterSession[]): Register {
  const activities = new Map<string, Set<string>>();
  const addActivity = (date: string, activity: RegisterRow['activity_type']) => {
    const codes = activities.get(date) ?? new Set<string>();
    codes.add(ACTIVITY[activity]?.short ?? 'OT');
    activities.set(date, codes);
  };
  for (const session of sessions) addActivity(dateOf(session.starts_at), session.activity_type);
  const leaveByLearner = new Map<string, LeaveRegisterRow[]>();
  for (const request of leave) {
    const requests = leaveByLearner.get(request.learner_id) ?? [];
    requests.push(request);
    leaveByLearner.set(request.learner_id, requests);
  }
  const byLearner = new Map<string, RegLearner>();
  let unverified = 0; let pending = 0;

  for (const r of rows) {
    addActivity(r.session_date, r.activity_type);
    let l = byLearner.get(r.learner_id);
    if (!l) { l = { id: r.learner_id, name: r.full_name ?? 'Unknown', cells: {}, present: 0, absent: 0, leave: 0 }; byLearner.set(r.learner_id, l); }
    let code = '·';
    if (r.status === 'present') { code = 'P'; l.present++; }
    else if (r.status === 'late') { code = 'LT'; l.present++; }
    else if (r.status === 'absent') { code = 'A'; l.absent++; }
    else if (r.status === 'on_leave') {
      const lv = leaveByLearner.get(r.learner_id)?.find((x) => r.session_date >= x.starts_on && r.session_date <= x.ends_on);
      code = lv?.code ?? 'L'; l.leave++;
    } else pending++;
    if (r.status && !r.verified) unverified++;
    const flagged = !!r.verification_method_used && !['geofence', 'placement_site', 'system'].includes(r.verification_method_used);
    (l.cells[r.session_date] ??= []).push({ code, title: r.title, verified: r.verified, flagged, activity: r.activity_type });
  }
  const dates = [...activities.keys()].sort();
  const dateActivity = Object.fromEntries(dates.map((d) => [d, [...activities.get(d)!].join(' / ')]));
  return { dates, dateActivity, learners: [...byLearner.values()].sort((a, b) => a.name.localeCompare(b.name)), unverified, pending };
}

export type RegisterExportMeta = { cohort: string; from: string; to: string; signoff?: Signed; sessions: RegisterSession[] };
export const auditTimestamp = (stamp: string) => `${dateOf(stamp)} ${timeOf(stamp)} SAST`;
export const attendanceCode = (cell: Cell) => cell.code + (cell.flagged ? '*' : '') + (!cell.verified && cell.code !== '·' ? '○' : '');
export const registerLegend = 'P present · LT late · A absent · L leave · ML maternity leave · · unmarked · * remote, evidence or manual entry · ○ awaiting verification';
export const signatureStatus = (session: RegisterSession, signoff?: Signed) =>
  session.session_signoffs ? 'Signed' : signoff ? 'Legacy period lock' : 'Awaiting signature';

function csvCell(value: string | number) {
  const text = String(value);
  const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/u.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CSV that opens cleanly in Excel. A DRAFT banner row is added unless the period is signed off. */
export function registerCsv(reg: Register, meta: RegisterExportMeta): string {
  const rows: (string | number)[][] = [
    ['Forvis Mazars attendance register', meta.cohort, `${meta.from} to ${meta.to}`, meta.signoff ? 'SIGNED OFF' : 'DRAFT'],
    ['Learner', ...reg.dates.map((d) => `${d} (${reg.dateActivity[d]})`), 'Present or late', 'Absent', 'Leave'],
  ];
  for (const l of reg.learners) {
    rows.push([l.name, ...reg.dates.map((d) => (l.cells[d] ?? []).map(attendanceCode).join('/')), l.present, l.absent, l.leave]);
  }
  rows.push([registerLegend], ['Totals count sessions. Multiple sessions on a day appear in start-time order.'], [],
    ['Manager sign-off', meta.signoff?.profiles?.full_name ?? '', meta.signoff ? auditTimestamp(meta.signoff.signed_at) : '',
      meta.signoff ? `${meta.signoff.period_start} to ${meta.signoff.period_end}` : ''],
    [], ['Date and time', 'Session', 'Activity', 'Facilitator sign-off', 'Signed by', 'Signed at']);
  for (const session of meta.sessions) {
    const signer = session.session_signoffs;
    rows.push([auditTimestamp(session.starts_at), session.title, ACTIVITY[session.activity_type].label, signatureStatus(session, meta.signoff),
      signer?.profiles?.full_name ?? '', signer ? auditTimestamp(signer.signed_at) : '']);
  }
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const downloadText = (filename: string, text: string, mime = 'text/csv;charset=utf-8') => downloadBlob(filename, new Blob([text], { type: mime }));
