import { query, rpc } from './rpc';
import { supabase } from '../supabase';
import type { LeaveBalance } from './models';

export const listMyBalances = () =>
  query<LeaveBalance[]>(supabase.from('leave_balances').select('leave_type_id, name, category, annual_days, accrual_days_worked, days_worked, entitled_days, taken_days, pending_days, remaining_days, absent_days, unpaid_owed_days, expires_on, expired'));
export const requestLeave = (type: string, start: string, end: string, reason: string, attachmentPath?: string) =>
  rpc('request_leave', { p_type: type, p_start: start, p_end: end, p_reason: reason, p_attachment_path: attachmentPath ?? null });
export const cancelLeave = (id: string) => rpc('cancel_leave', { p_id: id });
export const decideLeave = (id: string, decision: 'approved' | 'rejected', note?: string) =>
  rpc('decide_leave', { p_id: id, p_decision: decision, p_note: note ?? null });
