export type ActivityType = 'microsoft' | 'km' | 'pm' | 'wil' | 'other';
export type VerificationMethod = 'geofence' | 'placement_site' | 'evidence' | 'manual';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'on_leave';

export const ACTIVITY: Record<ActivityType, { label: string; short: string; color: string; bg: string }> = {
  microsoft: { label: 'Microsoft Training', short: 'MS', color: '#1d4ed8', bg: '#dbeafe' },
  km: { label: 'Knowledge Module (KM)', short: 'KM', color: '#6d28d9', bg: '#ede9fe' },
  pm: { label: 'Practical Module (PM)', short: 'PM', color: '#047857', bg: '#d1fae5' },
  wil: { label: 'Work Integrated Learning (WIL)', short: 'WIL', color: '#b45309', bg: '#fef3c7' },
  other: { label: 'Other', short: 'OT', color: '#475569', bg: '#e2e8f0' },
};
export const METHOD_LABEL: Record<string, string> = {
  geofence: 'GPS (venue)', placement_site: 'GPS (host site)', evidence: 'Evidence', manual: 'Manual', system: 'System',
};
export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present', late: 'Late', absent: 'Absent', on_leave: 'On leave',
};

export type SessionRow = {
  id: string; cohort_id: string; location_id: string; facilitator_id: string; title: string;
  activity_type: ActivityType; verification_method: VerificationMethod;
  starts_at: string; ends_at: string; is_active: boolean; is_live: boolean; open_ended: boolean; closed_at: string | null;
  late_after_minutes: number;
  locations?: { name: string } | null; cohorts?: { name: string } | null;
};
export type AttendanceRow = {
  id: string; session_id: string; learner_id: string; status: AttendanceStatus; marked_at: string;
  source: 'rpc' | 'staff' | 'system'; verification_method_used: string | null;
  distance_meters: number | null; evidence_path: string | null; note: string | null;
  facilitator_verified_at: string | null; locked_at: string | null;
};
export type RegisterRow = {
  learner_id: string; full_name: string | null; session_id: string; session_date: string; starts_at: string;
  title: string; activity_type: ActivityType; status: AttendanceStatus | null;
  verification_method_used: string | null; verified: boolean; locked: boolean;
};
export type LeaveRegisterRow = {
  id: string; learner_id: string; full_name: string | null; cohort_id: string | null; leave_type: string; code: string;
  category: 'ordinary' | 'extended'; starts_on: string; ends_on: string; working_days: number;
};
export type LeaveBalance = {
  learner_id: string; full_name: string | null; leave_type_id: string; name: string; code: string;
  category: 'ordinary' | 'extended'; annual_days: number; taken_days: number; pending_days: number; remaining_days: number;
  /** set = built up: 1 day per this many days worked (no yearly reset). null = fixed annual_days per calendar year */
  accrual_days_worked: number | null; days_worked: number; entitled_days: number;
  /** built-up leave only: leftover days expire on this date (6 months after the cohort ends) */
  expires_on: string | null; expired: boolean;
  /** days absent without a valid reason (automatic unpaid leave), taken off this type (Annual Leave only, else 0) */
  absent_days: number;
  /** absences the balance could not cover: they come off the next days earned (remaining never shows below 0) */
  unpaid_owed_days: number;
};
export type Cohort = { id: string; name: string; starts_on: string | null; ends_on: string | null };
export type LocationRow = {
  id: string; name: string; address: string | null; latitude: number; longitude: number;
  radius_meters: number; location_type: string; is_active: boolean; created_by: string | null;
};
