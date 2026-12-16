export type ActivityType = 'microsoft' | 'km' | 'pm' | 'wil' | 'other' | 'presence';
export type VerificationMethod = 'geofence' | 'placement_site' | 'evidence' | 'manual' | 'remote';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'on_leave';

// Activity categories use the brand's Vision palette (Starlight / Nova / Aurora, dark step) and Indigo Dye, with white text.
// Never use the Bold (red) palette here, and never mix Vision and Bold in one chart.
export const ACTIVITY: Record<ActivityType, { label: string; short: string; color: string; bg: string }> = {
  microsoft: { label: 'Microsoft Training', short: 'MS', color: '#FFFFFF', bg: '#336697' },
  km: { label: 'Knowledge Module (KM)', short: 'KM', color: '#FFFFFF', bg: '#1C8094' },
  pm: { label: 'Practical Module (PM)', short: 'PM', color: '#FFFFFF', bg: '#1D6960' },
  wil: { label: 'Work Integrated Learning (WIL)', short: 'WIL', color: '#FFFFFF', bg: '#171C8F' },
  presence: { label: 'Daily presence', short: 'DP', color: '#FFFFFF', bg: '#465050' },
  other: { label: 'Other', short: 'OT', color: '#FFFFFF', bg: '#727578' },
};
export const METHOD_LABEL: Record<string, string> = {
  remote: 'Remote check-in (no GPS)', geofence: 'GPS (venue)', placement_site: 'GPS (host site)', evidence: 'Evidence', manual: 'Manual', system: 'System',
};
export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present', late: 'Late', absent: 'Absent', on_leave: 'On leave',
};

export type SessionRow = {
  id: string; cohort_id: string; location_id: string | null; facilitator_id: string; title: string;
  activity_type: ActivityType; verification_method: VerificationMethod;
  starts_at: string; ends_at: string; is_active: boolean; is_live: boolean; open_ended: boolean; closed_at: string | null;
  late_after_minutes: number;
  locations?: { name: string } | null; cohorts?: { name: string } | null;
};
export type AttendanceRow = {
  id: string; session_id: string; learner_id: string; status: AttendanceStatus; marked_at: string;
  source: 'rpc' | 'staff' | 'system'; verification_method_used: string | null;
  distance_meters: number | null; evidence_path: string | null; evidence_paths: string[] | null; note: string | null;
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
  category: 'ordinary' | 'extended'; counts_against_balance: boolean; annual_days: number; taken_days: number; pending_days: number; remaining_days: number;
};
export type Cohort = { id: string; name: string; starts_on: string | null; ends_on: string | null };
/** What the learner hero shows. All of it is written by the admin on the Cohorts page. */
export type CoursePage = {
  name: string; course_title: string | null; welcome_text: string | null; description: string | null;
  objectives: string[]; cover_path: string | null;
};
export type LocationRow = {
  id: string; name: string; address: string | null; latitude: number; longitude: number;
  radius_meters: number; location_type: string; is_active: boolean; created_by: string | null;
};
