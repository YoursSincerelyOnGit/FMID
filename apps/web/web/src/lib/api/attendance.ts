import { query, rpc } from './rpc';
import { supabase } from '../supabase';
import type { Attendance, AttendanceStatus } from './models';

const COLS = 'id, session_id, learner_id, status, marked_at, source, verification_method_used, distance_meters, note, facilitator_verified_at, locked_at';

export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This device does not support location.'));
    navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Could not get your location. Turn on GPS and allow access.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
/** The distance maths happens in Postgres (mark_attendance), never here. */
export async function checkIn(sessionId: string): Promise<Attendance> {
  const pos = await getPosition();
  return rpc<Attendance>('mark_attendance', { p_session_id: sessionId, p_lat: pos.coords.latitude, p_lng: pos.coords.longitude });
}
export const staffMark = (sessionId: string, learnerId: string, status: AttendanceStatus, method: 'evidence' | 'manual', reason: string, evidencePath?: string) =>
  rpc<Attendance>('staff_mark_attendance', { p_session_id: sessionId, p_learner_id: learnerId, p_status: status, p_method: method, p_reason: reason, p_evidence_path: evidencePath ?? null });
export const verifySession = (sessionId: string) => rpc<number>('verify_session', { p_session_id: sessionId });
export const listSessionAttendance = (sessionId: string) =>
  query<Attendance[]>(supabase.from('attendance').select(`${COLS}, learner:profiles(full_name)`).eq('session_id', sessionId));
