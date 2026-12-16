import { supabase } from './supabase';
import { query } from './api/rpc';
import { loadRowsForCohorts } from './registerData';
import type { Cohort, RegisterRow } from './models';

export type Pending = { id: string; marked_at: string; cohort_id: string };
export type NextSession = { id: string; cohort_id: string; location_id: string; starts_at: string; title: string; activity_type: string };
export type SignState = 'none' | 'needs_approval' | 'ready' | 'signed';
export type CohortOverview = { cohort: Cohort; learners: number; rows: RegisterRow[]; pending: Pending[]; next: NextSession | null; sign: SignState };

/**
 * Where a cohort stands for sign-off, from the register rows of the period you pass in:
 *   none           no session has finished yet
 *   needs_approval a finished session still has records waiting for a facilitator / manager
 *   ready          every finished session is verified and at least one day is not signed off yet
 *   signed         every finished day in the period is signed off
 */
export function signState(rows: RegisterRow[], pendingCount: number, today: string): SignState {
  const past = rows.filter((r) => r.session_date < today);
  if (!past.length) return 'none';
  const open = past.filter((r) => !r.locked);
  if (!open.length) return 'signed';
  return pendingCount > 0 || open.some((r) => r.status && !r.verified) ? 'needs_approval' : 'ready';
}

/** One load for the manager's cohort list and dashboard: cohorts, learner counts, register rows, waiting approvals, next session. */
export async function loadCohortOverview(rowsFrom: string, today: string, signFrom: string) {
  const nowIso = new Date().toISOString();
  const [cohorts, learners, pendingRaw, upcoming] = await Promise.all([
    query<Cohort[]>(supabase.from('cohorts').select('*').order('name')),
    query<{ id: string; cohort_id: string | null }[]>(supabase.from('profiles').select('id, cohort_id').eq('role', 'learner').eq('is_active', true)),
    query<{ id: string; marked_at: string; sessions: { cohort_id: string } | { cohort_id: string }[] | null }[]>(supabase.from('attendance')
      .select('id, marked_at, sessions!inner(cohort_id, ends_at)').is('facilitator_verified_at', null).lt('sessions.ends_at', nowIso)),
    query<NextSession[]>(supabase.from('sessions').select('id, cohort_id, location_id, starts_at, title, activity_type').gte('starts_at', nowIso).order('starts_at').limit(1000)),
  ]);
  const byCohort = await loadRowsForCohorts(cohorts.map((c) => c.id), rowsFrom, today);
  const pending: Pending[] = pendingRaw.flatMap((p) => { const s = Array.isArray(p.sessions) ? p.sessions[0] : p.sessions; return s ? [{ id: p.id, marked_at: p.marked_at, cohort_id: s.cohort_id }] : []; });
  const list: CohortOverview[] = cohorts.map((c) => {
    const rows = byCohort[c.id] ?? []; const mine = pending.filter((p) => p.cohort_id === c.id);
    return { cohort: c, learners: learners.filter((l) => l.cohort_id === c.id).length, rows, pending: mine,
      next: upcoming.find((u) => u.cohort_id === c.id) ?? null, sign: signState(rows.filter((r) => r.session_date >= signFrom), mine.length, today) };
  });
  return { list, pending, upcoming };
}
