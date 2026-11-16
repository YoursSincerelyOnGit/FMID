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
