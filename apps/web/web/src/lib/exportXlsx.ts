import { buildXlsx, XLSX_MIME, type XCell, type XSheet } from './xlsx';
import type { Register } from './register';
import { ACTIVITY, METHOD_LABEL, STATUS_LABEL, type LeaveBalance, type LeaveRegisterRow, type RegisterRow } from './models';

export type RegisterExport = {
  reg: Register; rows: RegisterRow[]; leave: LeaveRegisterRow[]; balances: LeaveBalance[];
  meta: { cohort: string; from: string; to: string; signed: boolean; signedAt?: string; managerName?: string | null; facilitators: string[] };
};

/**
 * DEDAT register workbook:
 *   Register    : header, DRAFT / SIGNED OFF status, learners x days grid, totals, legend and sign-off block
 *   Leave       : approved leave in the period + ordinary leave balances
 *   Exceptions  : every record that was NOT verified by GPS (evidence / manual), so reviewers can see why
 * Unsigned periods carry a red DRAFT banner on every sheet, as on the PDF.
 */
export function registerWorkbook({ reg, rows, leave, balances, meta }: RegisterExport): Blob {
  const status: XCell = meta.signed
    ? { v: `SIGNED OFF${meta.signedAt ? ` on ${meta.signedAt}` : ''}`, style: 'bold' }
    : { v: 'DRAFT - THIS PERIOD IS NOT SIGNED OFF', style: 'draft' };
  const head = (title: string): XCell[][] => [
    [{ v: title, style: 'bold' }],
    ['Cohort', meta.cohort, '', 'Period', `${meta.from} to ${meta.to}`],
    [status],
    [],
  ];

  // ---- Register ----
  const actOf = (d: string) => reg.dateActivity[d] ?? '';
  const grid: XCell[][] = [
    ...head('Forvis Mazars attendance register'),
    [{ v: 'Learner', style: 'head' }, ...reg.dates.map((d) => ({ v: d, style: 'head' as const })), { v: 'Present', style: 'head' }, { v: 'Absent', style: 'head' }, { v: 'Leave', style: 'head' }],
    [{ v: 'Activity', style: 'note' }, ...reg.dates.map((d) => ({ v: actOf(d), style: 'note' as const }))],
    ...reg.learners.map((l): XCell[] => [l.name, ...reg.dates.map((d) => ({ v: (l.cells[d] ?? []).map((c) => c.code + (c.flagged ? '*' : '')).join('/'), style: 'center' as const })), l.present, l.absent, l.leave]),
    [],
    [{ v: 'Codes: P present, LT late, A absent, L leave, ML maternity / extended leave, * verified by evidence or manual entry (not GPS). Activity: MS Microsoft Training, KM Knowledge Module, PM Practical Module, WIL Work Integrated Learning, OT other.', style: 'note' }],
    [],
    [{ v: 'Sign-off', style: 'bold' }],
    ['Facilitator(s)', meta.facilitators.join(', ') || '-', '', 'Signature', '______________________', 'Date', '____________'],
    ['Manager', meta.managerName ?? '-', '', 'Signature', '______________________', 'Date', meta.signed ? (meta.signedAt ?? '') : '____________'],
  ];
  const registerSheet: XSheet = { name: 'Register', rows: grid, widths: [30, ...reg.dates.map(() => 11), 9, 9, 9], freeze: { rows: 6, cols: 1 } };

  // ---- Leave ----
  const leaveRows: XCell[][] = [
    ...head('Leave in this period'),
    ['Learner', 'Type', 'Category', 'From', 'To', 'Working days'].map((v) => ({ v, style: 'head' as const })),
    ...leave.map((l): XCell[] => [l.full_name ?? '', l.leave_type, l.category === 'extended' ? 'Extended' : 'Ordinary', l.starts_on, l.ends_on, l.working_days]),
    ...(leave.length ? [] : [[{ v: 'No approved leave in this period.', style: 'note' as const }] as XCell[]]),
    [],
    [{ v: `Leave balances (${new Date().getFullYear()})`, style: 'bold' }],
    ['Learner', 'Type', 'Entitlement', 'Taken', 'Pending', 'Remaining'].map((v) => ({ v, style: 'head' as const })),
    ...balances.filter((b) => b.category === 'ordinary').map((b): XCell[] => [b.full_name ?? '', b.name, b.annual_days, b.taken_days, b.pending_days, b.remaining_days]),
  ];
  const leaveSheet: XSheet = { name: 'Leave', rows: leaveRows, widths: [30, 26, 12, 12, 12, 14] };

  // ---- Exceptions: anything not verified by GPS ----
  const byLearner = new Map(reg.learners.map((l) => [l.id, l.name]));
  const exc = rows.filter((r) => r.status && r.verification_method_used && !['geofence', 'placement_site', 'system'].includes(r.verification_method_used))
    .sort((a, b) => a.session_date.localeCompare(b.session_date) || (byLearner.get(a.learner_id) ?? '').localeCompare(byLearner.get(b.learner_id) ?? ''));
  const excRows: XCell[][] = [
    ...head('Records not verified by GPS'),
    ['Date', 'Learner', 'Session', 'Activity', 'Status', 'Verified by', 'Approved'].map((v) => ({ v, style: 'head' as const })),
    ...exc.map((r): XCell[] => [r.session_date, byLearner.get(r.learner_id) ?? r.full_name ?? '', r.title, ACTIVITY[r.activity_type]?.label ?? '', r.status ? STATUS_LABEL[r.status] : '', METHOD_LABEL[r.verification_method_used ?? 'system'] ?? '', r.verified ? 'Yes' : 'Pending']),
    ...(exc.length ? [] : [[{ v: 'None. Every record in this period was verified by GPS or by the system.', style: 'note' as const }] as XCell[]]),
  ];
  const excSheet: XSheet = { name: 'Exceptions', rows: excRows, widths: [12, 28, 30, 30, 12, 18, 12] };

  return new Blob([buildXlsx([registerSheet, leaveSheet, excSheet]) as BlobPart], { type: XLSX_MIME });
}
