import { buildXlsx, XLSX_MIME, type XCell, type XSheet } from './xlsx';
import { attendanceCode, auditTimestamp, registerLegend, signatureStatus, type Register, type RegisterExportMeta } from './register';
import { ACTIVITY, METHOD_LABEL, STATUS_LABEL, type LeaveBalance, type LeaveRegisterRow, type RegisterRow } from './models';
import { saToday } from './time';

export type RegisterExport = {
  reg: Register; rows: RegisterRow[]; leave: LeaveRegisterRow[]; balances: LeaveBalance[];
  meta: RegisterExportMeta;
};

/**
 * DEDAT register workbook:
 *   Register    : header, DRAFT / SIGNED OFF status, learners x days grid, totals, legend and sign-off block
 *   Leave       : approved leave in the period + ordinary leave balances
 *   Verification: named facilitator signatures by session
 *   Exceptions  : evidence and manual entries, including pending claims
 * Unsigned periods carry a red DRAFT banner on every sheet, as on the PDF.
 */
export function registerWorkbook({ reg, rows, leave, balances, meta }: RegisterExport): Blob {
  const status: XCell = meta.signoff
    ? { v: `SIGNED OFF · ${auditTimestamp(meta.signoff.signed_at)}`, style: 'bold' }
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
    [{ v: 'Learner', style: 'head' }, ...reg.dates.map((d) => ({ v: d, style: 'head' as const })), { v: 'Present or late', style: 'head' }, { v: 'Absent', style: 'head' }, { v: 'Leave', style: 'head' }],
    [{ v: 'Activity', style: 'note' }, ...reg.dates.map((d) => ({ v: actOf(d), style: 'note' as const }))],
    ...reg.learners.map((l): XCell[] => [l.name, ...reg.dates.map((d) => ({ v: (l.cells[d] ?? []).map(attendanceCode).join('/'), style: 'center' as const })), l.present, l.absent, l.leave]),
    [],
    [{ v: registerLegend, style: 'note' }],
    [{ v: 'Totals count sessions. Multiple sessions on a day appear in start-time order.', style: 'note' }],
    [],
    ['Manager sign-off', meta.signoff?.profiles?.full_name ?? '', '', meta.signoff ? auditTimestamp(meta.signoff.signed_at) : 'Pending'],
    ['Signed period', meta.signoff ? `${meta.signoff.period_start} to ${meta.signoff.period_end}` : ''],
    ['Facilitator sign-off', 'See Verification sheet for each roster.'],
  ];
  const registerSheet: XSheet = { name: 'Register', rows: grid, widths: [30, ...reg.dates.map((d) => Math.max(12, actOf(d).length + 2)), 16, 9, 9], freeze: { rows: 6, cols: 1 } };

  const verificationSheet: XSheet = {
    name: 'Verification', widths: [25, 34, 36, 23, 30, 26],
    rows: [
      ...head('Facilitator roster sign-off'),
      ['Session start (SAST)', 'Session', 'Activity', 'Status', 'Signed by', 'Signed at (SAST)'].map((v) => ({ v, style: 'head' })),
      ...meta.sessions.map((s): XCell[] => [auditTimestamp(s.starts_at), s.title, ACTIVITY[s.activity_type].label,
        signatureStatus(s, meta.signoff), s.session_signoffs?.profiles?.full_name ?? '',
        s.session_signoffs ? auditTimestamp(s.session_signoffs.signed_at) : '']),
      ...(meta.signoff && meta.sessions.some((s) => !s.session_signoffs)
        ? [[], ['Legacy period locks predate named facilitator roster sign-off.']] : []),
    ],
  };

  // ---- Leave ----
  const leaveRows: XCell[][] = [
    ...head('Leave in this period'),
    ['Learner', 'Type', 'Category', 'From', 'To', 'Request working days'].map((v) => ({ v, style: 'head' as const })),
    ...leave.map((l): XCell[] => [l.full_name ?? '', l.leave_type, l.category === 'extended' ? 'Extended' : 'Ordinary', l.starts_on, l.ends_on, l.working_days]),
    ...(leave.length ? [] : [[{ v: 'No approved leave in this period.', style: 'note' as const }] as XCell[]]),
    [],
    [{ v: `Current leave balances (${saToday().slice(0, 4)})`, style: 'bold' }],
    ['Learner', 'Type', 'Entitlement', 'Taken', 'Pending', 'Remaining'].map((v) => ({ v, style: 'head' as const })),
    ...balances.filter((b) => b.counts_against_balance).map((b): XCell[] => [b.full_name ?? '', b.name, b.annual_days, b.taken_days, b.pending_days, b.remaining_days]),
  ];
  const leaveSheet: XSheet = { name: 'Leave', rows: leaveRows, widths: [30, 26, 12, 12, 12, 14] };

  // ---- Exceptions: anything not verified by GPS ----
  const byLearner = new Map(reg.learners.map((l) => [l.id, l.name]));
  const exc = rows.filter((r) => r.status && r.verification_method_used && !['geofence', 'placement_site', 'system'].includes(r.verification_method_used))
    .sort((a, b) => a.session_date.localeCompare(b.session_date) || (byLearner.get(a.learner_id) ?? '').localeCompare(byLearner.get(b.learner_id) ?? ''));
  const excRows: XCell[][] = [
    ...head('Evidence and manual attendance entries'),
    ['Date', 'Learner', 'Session', 'Activity', 'Status', 'Method', 'Verification'].map((v) => ({ v, style: 'head' as const })),
    ...exc.map((r): XCell[] => [r.session_date, byLearner.get(r.learner_id) ?? r.full_name ?? '', r.title, ACTIVITY[r.activity_type]?.label ?? '', r.status ? STATUS_LABEL[r.status] : '', METHOD_LABEL[r.verification_method_used ?? 'system'] ?? '', r.verified ? 'Yes' : 'Pending']),
    ...(exc.length ? [] : [[{ v: 'No evidence or manual entries in this period.', style: 'note' as const }] as XCell[]]),
  ];
  const excSheet: XSheet = { name: 'Exceptions', rows: excRows, widths: [12, 28, 30, 30, 12, 18, 12] };

  return new Blob([buildXlsx([registerSheet, verificationSheet, leaveSheet, excSheet]) as BlobPart], { type: XLSX_MIME });
}
