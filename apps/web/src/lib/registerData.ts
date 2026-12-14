import { supabase } from './supabase';
import { query, rpc } from './api/rpc';
import type { Cohort, LeaveBalance, LeaveRegisterRow, RegisterRow } from './models';
import { buildRegister } from './register';
import type { ActivityType } from './models';

export type Signer = { signed_at: string; profiles: { full_name: string | null } | null };
export type Signed = Signer & { id: string; period_start: string; period_end: string; revoked_at: string | null; revoke_reason: string | null };
export type RegisterSession = {
  id: string; title: string; activity_type: ActivityType; starts_at: string; ends_at: string;
  session_signoffs: Signer | null;
};
export const signerSelect = 'signed_at, profiles!session_signoffs_signed_by_fkey(full_name)';

export const loadCohorts = () => query<Cohort[]>(supabase.from('cohorts').select('*').order('name'));

// PostgREST caps each response. Use stable ordering and inclusive offsets.
export async function allPages<T>(load: (first: number, last: number) => Promise<T[]>): Promise<T[]> {
  const size = 500;
  const rows: T[] = [];
  for (let first = 0; ; first += size) {
    const page = await load(first, first + size - 1);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
export const validPeriod = (from: string, to: string) => isDate(from) && isDate(to) && from <= to;

export async function loadRegister(cohort: string, from: string, to: string) {
  const { rows, leave, signoffs, sessions } = await rpc<{
    rows: RegisterRow[]; leave: LeaveRegisterRow[]; signoffs: Signed[]; sessions: RegisterSession[];
  }>('register_snapshot', { p_cohort: cohort, p_start: from, p_end: to });
  const signoff = signoffs.find((s) => !s.revoked_at && s.period_start <= from && s.period_end >= to);
  return { cohort, from, to, reg: buildRegister(rows, leave, sessions), rows, leave, sessions, signoffs, signoff };
}

export async function loadBalances(learnerIds: string[]) {
  const batches: Promise<LeaveBalance[]>[] = [];
  for (let first = 0; first < learnerIds.length; first += 75) {
    const ids = learnerIds.slice(first, first + 75);
    batches.push(allPages((offset, last) => query<LeaveBalance[]>(supabase.from('leave_balances').select('*')
      .in('learner_id', ids).order('full_name').order('learner_id').order('leave_type_id').range(offset, last))));
  }
  return (await Promise.all(batches)).flat().sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? '') || a.name.localeCompare(b.name));
}
