import { supabase } from './supabase';
import { query, rpc } from './api/rpc';
import { addDays, saStart } from './time';
import type { SessionRow } from './models';

export type Opt = { id: string; name: string };
export type Att = { session_id: string; status: string; facilitator_verified_at: string | null };
export type SessionsData = {
  sessions: SessionRow[]; cohorts: Opt[]; att: Att[]; learners: { id: string; cohort_id: string }[];
};

/** Everything the Sessions page needs: the last 7 / next 14 days of sessions, who is expected and what is recorded. */
export async function loadFacilitatorSessions(profileId: string, today: string): Promise<SessionsData> {
  await rpc('sweep_sessions').catch(() => undefined);   // closes finished sessions and records absentees (safety net for the cron job)
  const [sessions, links] = await Promise.all([
    query<SessionRow[]>(supabase.from('sessions').select('*, cohorts(name), locations(name)')
      .gte('starts_at', saStart(addDays(today, -7))).lt('starts_at', saStart(addDays(today, 15))).order('starts_at')),
    query<{ cohorts: Opt | Opt[] | null }[]>(supabase.from('cohort_facilitators').select('cohorts(id, name)').eq('facilitator_id', profileId)),
  ]);
  const cohorts = links.flatMap((l) => (Array.isArray(l.cohorts) ? l.cohorts : l.cohorts ? [l.cohorts] : []));
  const ids = sessions.map((s) => s.id);
  const cohortIds = [...new Set([...sessions.map((s) => s.cohort_id), ...cohorts.map((c) => c.id)])];
  const [att, learners] = await Promise.all([
    ids.length ? query<Att[]>(supabase.from('attendance').select('session_id, status, facilitator_verified_at').in('session_id', ids)) : Promise.resolve([] as Att[]),
    cohortIds.length ? query<{ id: string; cohort_id: string }[]>(supabase.from('profiles').select('id, cohort_id').eq('role', 'learner').eq('is_active', true).in('cohort_id', cohortIds)) : Promise.resolve([]),
  ]);
  return { sessions, cohorts, att, learners };
}

/** Per-session numbers used by the cards and the stat strip. */
export function sessionStat(data: SessionsData, s: SessionRow) {
  const rows = data.att.filter((a) => a.session_id === s.id);
  const here = rows.filter((a) => a.status === 'present' || a.status === 'late').length;
  const onLeave = rows.filter((a) => a.status === 'on_leave').length;
  const expected = data.learners.filter((l) => l.cohort_id === s.cohort_id).length;
  // only learner claims from outside the venue (uploaded evidence) are "pending"; GPS, system and facilitator-made rows are verified automatically
  return { here, onLeave, expected, hasRows: rows.length > 0, pending: rows.filter((a) => !a.facilitator_verified_at).length };
}
