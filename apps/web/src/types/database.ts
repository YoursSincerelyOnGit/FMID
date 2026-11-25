
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "attendance": {
                  Row: {
                    "distance_meters": number | null,"evidence_path": string | null,"facilitator_verified_at": string | null,"facilitator_verified_by": string | null,"id": string,"learner_id": string,"loc_latitude": number | null,"loc_longitude": number | null,"loc_radius_meters": number | null,"locked_at": string | null,"marked_at": string,"marked_lat": number | null,"marked_lng": number | null,"note": string | null,"session_id": string,"source": string,"status": string,"verification_method_used": string | null
                  }
                  Insert: {
                    "distance_meters"?: number | null,"evidence_path"?: string | null,"facilitator_verified_at"?: string | null,"facilitator_verified_by"?: string | null,"id"?: string,"learner_id": string,"loc_latitude"?: number | null,"loc_longitude"?: number | null,"loc_radius_meters"?: number | null,"locked_at"?: string | null,"marked_at"?: string,"marked_lat"?: number | null,"marked_lng"?: number | null,"note"?: string | null,"session_id": string,"source"?: string,"status": string,"verification_method_used"?: string | null
                  }
                  Update: {
                    "distance_meters"?: number | null,"evidence_path"?: string | null,"facilitator_verified_at"?: string | null,"facilitator_verified_by"?: string | null,"id"?: string,"learner_id"?: string,"loc_latitude"?: number | null,"loc_longitude"?: number | null,"loc_radius_meters"?: number | null,"locked_at"?: string | null,"marked_at"?: string,"marked_lat"?: number | null,"marked_lng"?: number | null,"note"?: string | null,"session_id"?: string,"source"?: string,"status"?: string,"verification_method_used"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_facilitator_verified_by_fkey"
      columns: ["facilitator_verified_by"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "attendance_facilitator_verified_by_fkey"
      columns: ["facilitator_verified_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "attendance_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendance_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"attendance_events": {
                  Row: {
                    "actor_id": string | null,"attendance_id": string,"created_at": string,"from_status": string | null,"id": number,"learner_id": string,"reason": string | null,"session_id": string,"source": string,"to_status": string
                  }
                  Insert: {
                    "actor_id"?: string | null,"attendance_id": string,"created_at"?: string,"from_status"?: string | null,"id"?: never,"learner_id": string,"reason"?: string | null,"session_id": string,"source": string,"to_status": string
                  }
                  Update: {
                    "actor_id"?: string | null,"attendance_id"?: string,"created_at"?: string,"from_status"?: string | null,"id"?: never,"learner_id"?: string,"reason"?: string | null,"session_id"?: string,"source"?: string,"to_status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"cohort_facilitators": {
                  Row: {
                    "cohort_id": string,"facilitator_id": string
                  }
                  Insert: {
                    "cohort_id": string,"facilitator_id": string
                  }
                  Update: {
                    "cohort_id"?: string,"facilitator_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cohort_facilitators_cohort_id_fkey"
      columns: ["cohort_id"]
isOneToOne: false
      referencedRelation: "cohorts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cohort_facilitators_facilitator_id_fkey"
      columns: ["facilitator_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "cohort_facilitators_facilitator_id_fkey"
      columns: ["facilitator_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cohorts": {
                  Row: {
                    "created_at": string,"ends_on": string | null,"id": string,"name": string,"starts_on": string | null
                  }
                  Insert: {
                    "created_at"?: string,"ends_on"?: string | null,"id"?: string,"name": string,"starts_on"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"ends_on"?: string | null,"id"?: string,"name"?: string,"starts_on"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"issue_messages": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"id": string,"issue_id": string
                  }
                  Insert: {
                    "author_id": string,"body": string,"created_at"?: string,"id"?: string,"issue_id": string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"issue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "issue_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "issue_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "issue_messages_issue_id_fkey"
      columns: ["issue_id"]
isOneToOne: false
      referencedRelation: "issues"
      referencedColumns: ["id"]
    }
                  ]
                },"issues": {
                  Row: {
                    "assignee_id": string | null,"category": string,"created_at": string,"description": string,"id": string,"reporter_id": string,"resolved_at": string | null,"status": string,"updated_at": string
                  }
                  Insert: {
                    "assignee_id"?: string | null,"category": string,"created_at"?: string,"description": string,"id"?: string,"reporter_id": string,"resolved_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "assignee_id"?: string | null,"category"?: string,"created_at"?: string,"description"?: string,"id"?: string,"reporter_id"?: string,"resolved_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "issues_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "issues_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "issues_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "issues_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"learner_placements": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ends_on": string,"id": string,"learner_id": string,"location_id": string,"starts_on": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ends_on": string,"id"?: string,"learner_id": string,"location_id": string,"starts_on": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ends_on"?: string,"id"?: string,"learner_id"?: string,"location_id"?: string,"starts_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "learner_placements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "learner_placements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "learner_placements_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "learner_placements_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "learner_placements_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    }
                  ]
                },"leave_requests": {
                  Row: {
                    "attachment_path": string | null,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"ends_on": string,"half_day": boolean,"id": string,"learner_id": string,"leave_type_id": string,"reason": string | null,"starts_on": string,"status": string,"working_days": number
                  }
                  Insert: {
                    "attachment_path"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"ends_on": string,"half_day"?: boolean,"id"?: string,"learner_id": string,"leave_type_id": string,"reason"?: string | null,"starts_on": string,"status"?: string,"working_days": number
                  }
                  Update: {
                    "attachment_path"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"ends_on"?: string,"half_day"?: boolean,"id"?: string,"learner_id"?: string,"leave_type_id"?: string,"reason"?: string | null,"starts_on"?: string,"status"?: string,"working_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "leave_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "leave_requests_learner_id_fkey"
      columns: ["learner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_leave_type_id_fkey"
      columns: ["leave_type_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["leave_type_id"]
    },{
      foreignKeyName: "leave_requests_leave_type_id_fkey"
      columns: ["leave_type_id"]
isOneToOne: false
      referencedRelation: "leave_types"
      referencedColumns: ["id"]
    }
                  ]
                },"leave_types": {
                  Row: {
                    "accrual_days_worked": number | null,"annual_days": number,"category": string,"code": string | null,"counts_against_balance": boolean,"id": string,"is_active": boolean,"manager_only": boolean,"attendance_status": string,"only_after_type_id": string | null,"name": string,"requires_attachment": boolean
                  }
                  Insert: {
                    "accrual_days_worked"?: number | null,"annual_days"?: number,"category"?: string,"code"?: string | null,"counts_against_balance"?: boolean,"id"?: string,"is_active"?: boolean,"manager_only"?: boolean,"attendance_status"?: string,"only_after_type_id"?: string | null,"name": string,"requires_attachment"?: boolean
                  }
                  Update: {
                    "accrual_days_worked"?: number | null,"annual_days"?: number,"category"?: string,"code"?: string | null,"counts_against_balance"?: boolean,"id"?: string,"is_active"?: boolean,"manager_only"?: boolean,"attendance_status"?: string,"only_after_type_id"?: string | null,"name"?: string,"requires_attachment"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"locations": {
                  Row: {
                    "address": string | null,"created_at": string,"id": string,"is_active": boolean,"latitude": number,"location_type": string,"longitude": number,"name": string,"radius_meters": number,"updated_at": string
                  }
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"latitude": number,"location_type"?: string,"longitude": number,"name": string,"radius_meters"?: number,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"latitude"?: number,"location_type"?: string,"longitude"?: number,"name"?: string,"radius_meters"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "cohort_id": string | null,"created_at": string,"deactivated_at": string | null,"email": string | null,"full_name": string | null,"id": string,"is_active": boolean,"role": string,"updated_at": string
                  }
                  Insert: {
                    "cohort_id"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"email"?: string | null,"full_name"?: string | null,"id": string,"is_active"?: boolean,"role"?: string,"updated_at"?: string
                  }
                  Update: {
                    "cohort_id"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"email"?: string | null,"full_name"?: string | null,"id"?: string,"is_active"?: boolean,"role"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_cohort_fk"
      columns: ["cohort_id"]
isOneToOne: false
      referencedRelation: "cohorts"
      referencedColumns: ["id"]
    }
                  ]
                },"public_holidays": {
                  Row: {
                    "holiday_on": string,"name": string
                  }
                  Insert: {
                    "holiday_on": string,"name": string
                  }
                  Update: {
                    "holiday_on"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sessions": {
                  Row: {
                    "activity_type": string,"cohort_id": string,"created_at": string,"ends_at": string,"facilitator_id": string,"id": string,"is_active": boolean,"is_live": boolean,"late_after_minutes": number,"location_id": string,"starts_at": string,"title": string,"updated_at": string,"verification_method": string
                  }
                  Insert: {
                    "activity_type"?: string,"cohort_id": string,"created_at"?: string,"ends_at": string,"facilitator_id": string,"id"?: string,"is_active"?: boolean,"is_live"?: boolean,"late_after_minutes"?: number,"location_id": string,"starts_at": string,"title": string,"updated_at"?: string,"verification_method"?: string
                  }
                  Update: {
                    "activity_type"?: string,"cohort_id"?: string,"created_at"?: string,"ends_at"?: string,"facilitator_id"?: string,"id"?: string,"is_active"?: boolean,"is_live"?: boolean,"late_after_minutes"?: number,"location_id"?: string,"starts_at"?: string,"title"?: string,"updated_at"?: string,"verification_method"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sessions_cohort_id_fkey"
      columns: ["cohort_id"]
isOneToOne: false
      referencedRelation: "cohorts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sessions_facilitator_id_fkey"
      columns: ["facilitator_id"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "sessions_facilitator_id_fkey"
      columns: ["facilitator_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sessions_location_id_fkey"
      columns: ["location_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id"]
    }
                  ]
                },"signoffs": {
                  Row: {
                    "cohort_id": string,"id": string,"note": string | null,"period_end": string,"period_start": string,"revoke_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"signed_at": string,"signed_by": string
                  }
                  Insert: {
                    "cohort_id": string,"id"?: string,"note"?: string | null,"period_end": string,"period_start": string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"signed_at"?: string,"signed_by": string
                  }
                  Update: {
                    "cohort_id"?: string,"id"?: string,"note"?: string | null,"period_end"?: string,"period_start"?: string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"signed_at"?: string,"signed_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "signoffs_cohort_id_fkey"
      columns: ["cohort_id"]
isOneToOne: false
      referencedRelation: "cohorts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "signoffs_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "signoffs_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "signoffs_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "leave_balances"
      referencedColumns: ["learner_id"]
    },{
      foreignKeyName: "signoffs_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "leave_balances": {
                  Row: {
                    "absent_days": number | null,"accrual_days_worked": number | null,"annual_days": number | null,"category": string | null,"code": string | null,"days_worked": number | null,"entitled_days": number | null,"expired": boolean | null,"expires_on": string | null,"full_name": string | null,"learner_id": string | null,"leave_type_id": string | null,"name": string | null,"pending_days": number | null,"remaining_days": number | null,"taken_days": number | null,"unpaid_owed_days": number | null,"year": number | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "admin_update_profile":
{ Args: { "p_id": string,"p_patch": Json }; Returns: {
              "cohort_id": string | null,
"created_at": string,
"deactivated_at": string | null,
"email": string | null,
"full_name": string | null,
"id": string,
"is_active": boolean,
"role": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"app_tz":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"can_read_all":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"cancel_leave":
{ Args: { "p_id": string }; Returns: {
              "attachment_path": string | null,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"ends_on": string,
"id": string,
"learner_id": string,
"leave_type_id": string,
"reason": string | null,
"starts_on": string,
"status": string,
"working_days": number
            }
                          SetofOptions: {
        from: "*"
        to: "leave_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_finished_sessions":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"create_sessions":
{ Args: { "p_rows": Json }; Returns: {
              "activity_type": string,
"cohort_id": string,
"created_at": string,
"ends_at": string,
"facilitator_id": string,
"id": string,
"is_active": boolean,
"is_live": boolean,
"late_after_minutes": number,
"location_id": string,
"starts_at": string,
"title": string,
"updated_at": string,
"verification_method": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "sessions"
        isOneToOne: false
        isSetofReturn: true
      } },
"decide_leave":
{ Args: { "p_decision": string,"p_id": string,"p_note"?: string }; Returns: {
              "attachment_path": string | null,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"ends_on": string,
"id": string,
"learner_id": string,
"leave_type_id": string,
"reason": string | null,
"starts_on": string,
"status": string,
"working_days": number
            }
                          SetofOptions: {
        from: "*"
        to: "leave_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"fill_session_attendance":
{ Args: { "p_session_id": string }; Returns: number
                           },
"has_role":
{ Args: { "p_roles": (string)[] }; Returns: boolean
                           },
"haversine_m":
{ Args: { "lat1": number,"lat2": number,"lng1": number,"lng2": number }; Returns: number
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_facilitator":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_facilitator_of":
{ Args: { "p_cohort": string }; Returns: boolean
                           },
"is_learner":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_manager":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_period_signed":
{ Args: { "p_cohort": string,"p_date": string }; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"leave_used_days":
{ Args: { "p_learner": string,"p_statuses": (string)[],"p_type": string,"p_year": number }; Returns: number
                           },
"mark_attendance":
{ Args: { "p_lat": number,"p_lng": number,"p_session_id": string }; Returns: {
              "distance_meters": number | null,
"evidence_path": string | null,
"facilitator_verified_at": string | null,
"facilitator_verified_by": string | null,
"id": string,
"learner_id": string,
"loc_latitude": number | null,
"loc_longitude": number | null,
"loc_radius_meters": number | null,
"locked_at": string | null,
"marked_at": string,
"marked_lat": number | null,
"marked_lng": number | null,
"note": string | null,
"session_id": string,
"source": string,
"status": string,
"verification_method_used": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "attendance"
        isOneToOne: true
        isSetofReturn: false
      } },
"my_cohort_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"open_due_sessions":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"request_leave":
{ Args: { "p_attachment_path"?: string,"p_end": string,"p_half_day"?: boolean,"p_reason": string,"p_start": string,"p_type": string }; Returns: {
              "attachment_path": string | null,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"ends_on": string,
"id": string,
"learner_id": string,
"leave_type_id": string,
"reason": string | null,
"starts_on": string,
"status": string,
"working_days": number
            }
                          SetofOptions: {
        from: "*"
        to: "leave_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"revoke_signoff":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "cohort_id": string,
"id": string,
"note": string | null,
"period_end": string,
"period_start": string,
"revoke_reason": string | null,
"revoked_at": string | null,
"revoked_by": string | null,
"signed_at": string,
"signed_by": string
            }
                          SetofOptions: {
        from: "*"
        to: "signoffs"
        isOneToOne: true
        isSetofReturn: false
      } },
"sign_off_period":
{ Args: { "p_cohort": string,"p_end": string,"p_note"?: string,"p_start": string }; Returns: {
              "cohort_id": string,
"id": string,
"note": string | null,
"period_end": string,
"period_start": string,
"revoke_reason": string | null,
"revoked_at": string | null,
"revoked_by": string | null,
"signed_at": string,
"signed_by": string
            }
                          SetofOptions: {
        from: "*"
        to: "signoffs"
        isOneToOne: true
        isSetofReturn: false
      } },
"staff_mark_attendance":
{ Args: { "p_evidence_path"?: string,"p_learner_id": string,"p_method": string,"p_reason": string,"p_session_id": string,"p_status": string }; Returns: {
              "distance_meters": number | null,
"evidence_path": string | null,
"facilitator_verified_at": string | null,
"facilitator_verified_by": string | null,
"id": string,
"learner_id": string,
"loc_latitude": number | null,
"loc_longitude": number | null,
"loc_radius_meters": number | null,
"locked_at": string | null,
"marked_at": string,
"marked_lat": number | null,
"marked_lng": number | null,
"note": string | null,
"session_id": string,
"source": string,
"status": string,
"verification_method_used": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "attendance"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_live_session":
{ Args: { "p_activity"?: string,"p_cohort": string,"p_location": string,"p_minutes"?: number,"p_title": string }; Returns: {
              "activity_type": string,
"cohort_id": string,
"created_at": string,
"ends_at": string,
"facilitator_id": string,
"id": string,
"is_active": boolean,
"is_live": boolean,
"late_after_minutes": number,
"location_id": string,
"starts_at": string,
"title": string,
"updated_at": string,
"verification_method": string
            }
                          SetofOptions: {
        from: "*"
        to: "sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"verify_session":
{ Args: { "p_session_id": string }; Returns: number
                           },
"working_days_between":
{ Args: { "a": string,"b": string }; Returns: number
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const

