import { rpc } from './rpc';
export const signOffPeriod = (cohort: string, start: string, end: string, note?: string) =>
  rpc('sign_off_period', { p_cohort: cohort, p_start: start, p_end: end, p_note: note ?? null });
export const revokeSignoff = (id: string, reason: string) => rpc('revoke_signoff', { p_id: id, p_reason: reason });
