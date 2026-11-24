// Hand-written until `npm run types` is wired in; then derive these from Database['public']['Tables'].
export type ActivityType = 'microsoft' | 'km' | 'pm' | 'wil' | 'other';
export type VerificationMethod = 'geofence' | 'placement_site' | 'evidence' | 'manual';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'on_leave';

export type Session = {
  id: string; cohort_id: string; location_id: string; facilitator_id: string; title: string;
  activity_type: ActivityType; verification_method: VerificationMethod;
  starts_at: string; ends_at: string; is_active: boolean; is_live: boolean;
};
export type Attendance = {
  id: string; session_id: string; learner_id: string; status: AttendanceStatus; marked_at: string;
  source: 'rpc' | 'staff' | 'system'; verification_method_used: VerificationMethod | 'system' | null;
  distance_meters: number | null; note: string | null;
  facilitator_verified_at: string | null; locked_at: string | null;
};
export type LeaveBalance = {
  leave_type_id: string; name: string; category: 'ordinary' | 'extended';
  annual_days: number; taken_days: number; pending_days: number; remaining_days: number;
  accrual_days_worked: number | null; days_worked: number; entitled_days: number; expires_on: string | null; expired: boolean;
  absent_days: number; unpaid_owed_days: number;
};
export type NewSession = {
  cohort_id: string; location_id: string; title: string; activity_type: ActivityType;
  verification_method: VerificationMethod; starts_at: string; ends_at: string;
};
