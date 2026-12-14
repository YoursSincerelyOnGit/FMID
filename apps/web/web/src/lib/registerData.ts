import { supabase } from './supabase';
import { query } from './api/rpc';
import type { Cohort, LeaveBalance, LeaveRegisterRow, RegisterRow } from './models';
import { buildRegister } from './register';

export type Signed = { id: string; period_start: string; period_end: string; signed_at: string; profiles: { full_name: string | null } | null };

export const loadCohorts = () => query<Cohort[]>(supabase.from('cohorts').select('*').order('name'));

/** Register grid + sign-off state for one cohort and period. Leave codes are best-effort (RLS decides who sees them). */
export async function loadRegister(cohort: string, from: string, to: string) {
  const [rows, leave, signoffs] = await Promise.all([
    query<RegisterRow[]>(supabase.rpc('register_rows', { p_cohort: cohort, p_start: from, p_end: to })),
    query<LeaveRegisterRow[]>(supabase.from('leave_register').select('*').eq('cohort_id', cohort).lte('starts_on', to).gte('ends_on', from)).catch(() => [] as LeaveRegisterRow[]),
    query<Signed[]>(supabase.from('signoffs').select('id, period_start, period_end, signed_at, profiles!signoffs_signed_by_fkey(full_name)')
      .eq('cohort_id', cohort).is('revoked_at', null).lte('period_start', from).gte('period_end', to)),
  ]);
  return { reg: buildRegister(rows, leave), rows, leave, signoff: signoffs[0] ?? null };
}
export const loadBalances = (learnerIds: string[]) =>
  learnerIds.length ? query<LeaveBalance[]>(supabase.from('leave_balances').select('*').in('learner_id', learnerIds)) : Promise.resolve([] as LeaveBalance[]);

/** One cohort's register rows for a date range (a row per learner per session). */
export const loadRegisterRows = (cohort: string, from: string, to: string) =>
  query<RegisterRow[]>(supabase.rpc('register_rows', { p_cohort: cohort, p_start: from, p_end: to }));
/** Several cohorts at once, in parallel. Used by the Insights tab and the manager dashboard. */
export async function loadRowsForCohorts(cohortIds: string[], from: string, to: string) {
  const all = await Promise.all(cohortIds.map((id) => loadRegisterRows(id, from, to).then((rows) => [id, rows] as const)));
  return Object.fromEntries(all) as Record<string, RegisterRow[]>;
}

/** Builds the DEDAT Excel workbook (register + leave + exceptions) for one cohort and period. */
export async function buildRegisterExcel(cohort: string, cohortName: string, from: string, to: string) {
  const [{ registerWorkbook }, base, facilitators] = await Promise.all([
    import('./exportXlsx'),
    loadRegister(cohort, from, to),
    query<{ profiles: { full_name: string | null } | { full_name: string | null }[] | null }[]>(supabase.from('cohort_facilitators').select('profiles(full_name)').eq('cohort_id', cohort)),
  ]);
  const balances = await loadBalances(base.reg.learners.map((l) => l.id));
  const facNames = facilitators.flatMap((f) => (Array.isArray(f.profiles) ? f.profiles : f.profiles ? [f.profiles] : [])).map((p) => p.full_name).filter(Boolean) as string[];
  const signed = !!base.signoff;
  const blob = registerWorkbook({ reg: base.reg, rows: base.rows, leave: base.leave, balances,
    meta: { cohort: cohortName, from, to, signed, signedAt: base.signoff?.signed_at.slice(0, 10), managerName: base.signoff?.profiles?.full_name, facilitators: facNames } });
  return { blob, filename: `Forvis-Mazars-register-${cohortName}-${from}-${to}${signed ? '' : '-DRAFT'}.xlsx` };
}
