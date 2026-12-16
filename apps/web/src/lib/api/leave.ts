import { query, rpc } from './rpc';
import { supabase } from '../supabase';
import type { LeaveBalance } from './models';

export const listMyBalances = () =>
  query<LeaveBalance[]>(supabase.from('leave_balances').select('leave_type_id, name, category, annual_days, taken_days, pending_days, remaining_days'));
export const requestLeave = (type: string, start: string, end: string, reason: string, attachmentPath?: string) =>
  rpc('request_leave', { p_type: type, p_start: start, p_end: end, p_reason: reason, p_attachment_path: attachmentPath ?? null });
export const cancelLeave = (id: string) => rpc('cancel_leave', { p_id: id });
export const decideLeave = (id: string, decision: 'approved' | 'rejected', note?: string) =>
  rpc('decide_leave', { p_id: id, p_decision: decision, p_note: note ?? null });

/** Older projects can read leave history before the sick-certificate migration is applied. */
export async function loadLeaveHistory<T>(load: (certificateField: string) => PromiseLike<{
  data: unknown; error: { code: string; message: string } | null;
}>) {
  let result = await load('needs_sick_certificate,');
  const legacy = result.error?.code === '42703' && result.error.message.includes('needs_sick_certificate');
  if (legacy) result = await load('');
  return { rows: await query<T[]>(Promise.resolve(result)), certificatesAvailable: !legacy };
}
