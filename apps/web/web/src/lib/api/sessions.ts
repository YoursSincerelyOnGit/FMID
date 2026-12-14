import { query, rpc } from './rpc';
import { supabase } from '../supabase';
import type { NewSession, Session } from './models';

const COLS = 'id, cohort_id, location_id, facilitator_id, title, activity_type, verification_method, starts_at, ends_at, is_active, is_live';

/** RLS decides what the caller can see (learner: own cohort; facilitator: theirs; manager/dedat: all). */
export const listSessions = (fromIso: string, toIso: string) =>
  query<Session[]>(supabase.from('sessions').select(`${COLS}, location:locations(name)`)
    .gte('starts_at', fromIso).lt('starts_at', toIso).order('starts_at'));

/** One call, one transaction: a 6-week bootcamp is ONE request, not 30. */
export const createSessions = (rows: NewSession[]) => rpc<Session[]>('create_sessions', { p_rows: rows });
export const startLiveSession = (cohort: string, location: string, title: string, minutes = 120) =>
  rpc<Session>('start_live_session', { p_cohort: cohort, p_location: location, p_title: title, p_minutes: minutes });
