-- =====================================================
-- 20261119100000  Facilitator controls
--  A. Facilitators can remove the locations they added
--  B. Off-site attendance claim: a learner outside the geofence can still mark themselves present
--     by giving a reason (and optionally uploading files / photos). The facilitator reviews it.
--  C. Facilitators can approve a single pending record at any time (approve_attendance)
--  D. Editing a session: location / time / method can only change BEFORE it starts
--  E. Sessions close themselves at their end time (cron + sweep_sessions() fallback)
--  F. Sign-off only locks days that have already happened (upcoming sessions stay open)
-- Never edit this file once pushed: write a new migration instead.
-- =====================================================

-- ---------- A. Locations: a facilitator may delete the locations they created ----------
-- Managers/admins can still delete any location. A location used by sessions or placements is refused by
-- the foreign keys (the UI tells the user to untick Active instead).
drop policy if exists locations_delete on public.locations;
create policy locations_delete on public.locations for delete to authenticated using (
  (select public.is_manager())
  or (public.is_facilitator() and created_by = (select auth.uid())));

-- ---------- B. Off-site attendance claim ----------
-- One new column: every file the learner attached. evidence_path keeps the first file (older screens read it).
alter table public.attendance add column if not exists evidence_paths text[] not null default '{}';

-- Learner claims presence from outside the venue (or when GPS fails), with a mandatory reason.
-- The row is saved as method 'evidence', so the existing attendance_auto_verify() trigger leaves it PENDING
-- until the facilitator approves it. Files are optional (max 5), uploaded first to evidence/<own id>/...
create function public.submit_offsite_claim(
  p_session_id uuid, p_reason text, p_evidence_paths text[] default '{}',
  p_lat double precision default null, p_lng double precision default null)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare
  v_uid uuid := (select auth.uid());
  v_p record; v_s public.sessions; v_row public.attendance;
  v_loc public.locations;                       -- stays NULL when there is no site to measure against
  v_dist double precision; v_status text; v_day date; v_path text;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select role, cohort_id, is_active into v_p from public.profiles where id = v_uid;
  if not found or not v_p.is_active or v_p.role <> 'learner' then
    raise exception 'Only active learners can mark attendance' using errcode = '42501'; end if;
  if v_p.cohort_id is null then raise exception 'You are not assigned to a cohort' using errcode = '22023'; end if;

  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if v_s.cohort_id <> v_p.cohort_id then raise exception 'This session is not for your cohort' using errcode = '42501'; end if;
  if not v_s.is_active or now() < v_s.starts_at - interval '5 minutes' or now() > v_s.ends_at then
    raise exception 'Check-in is not open for this session' using errcode = '22023'; end if;
  if v_s.verification_method not in ('geofence', 'placement_site') then
    raise exception 'This session does not use GPS check-in. Use the check-in method shown on the session.' using errcode = '22023'; end if;

  if length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Please explain why you are not at the venue (at least 10 characters)' using errcode = '22023'; end if;
  if coalesce(array_length(p_evidence_paths, 1), 0) > 5 then
    raise exception 'You can attach at most 5 files' using errcode = '22023'; end if;
  foreach v_path in array coalesce(p_evidence_paths, '{}') loop
    if split_part(v_path, '/', 1) <> v_uid::text then
      raise exception 'Files must be uploaded to your own folder' using errcode = '22023'; end if;
  end loop;

  v_day := (v_s.starts_at at time zone public.app_tz())::date;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status = 'approved'
             and v_day between r.starts_on and r.ends_on) then
    raise exception 'You are on approved leave for this day' using errcode = '22023'; end if;
  if exists (select 1 from public.attendance a where a.session_id = p_session_id and a.learner_id = v_uid) then
    raise exception 'Attendance already recorded' using errcode = '23505'; end if;

  -- Best effort: record where the learner was and how far from the site, so the facilitator can judge the claim.
  if p_lat is not null and p_lng is not null then
    if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      raise exception 'Invalid coordinates' using errcode = '22023'; end if;
    if v_s.verification_method = 'geofence' then
      select * into v_loc from public.locations where id = v_s.location_id;
    else
      select l.* into v_loc from public.learner_placements lp
        join public.locations l on l.id = lp.location_id
       where lp.learner_id = v_uid and v_day between lp.starts_on and lp.ends_on
       order by lp.starts_on desc limit 1;
    end if;
    if v_loc.id is not null then
      v_dist := public.haversine_m(p_lat, p_lng, v_loc.latitude, v_loc.longitude);
      if v_dist <= v_loc.radius_meters then
        raise exception 'You are at the venue (% m away). Use the normal Check in button.', round(v_dist)::text using errcode = '22023'; end if;
    end if;
  end if;

  v_status := case when now() > v_s.starts_at + make_interval(mins => v_s.late_after_minutes) then 'late' else 'present' end;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used, note,
      evidence_path, evidence_paths, marked_lat, marked_lng, distance_meters, loc_latitude, loc_longitude, loc_radius_meters)
  values (p_session_id, v_uid, v_status, 'rpc', 'evidence', trim(p_reason),
      p_evidence_paths[1], coalesce(p_evidence_paths, '{}'), p_lat, p_lng, v_dist, v_loc.latitude, v_loc.longitude, v_loc.radius_meters)
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.submit_offsite_claim(uuid, text, text[], double precision, double precision) from public, anon;
grant  execute on function public.submit_offsite_claim(uuid, text, text[], double precision, double precision) to authenticated;

-- ---------- C. Approve ONE pending record (works while the session is still running) ----------
create function public.approve_attendance(p_attendance_id uuid)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare v_a public.attendance; v_s public.sessions; v_row public.attendance;
begin
  select * into v_a from public.attendance where id = p_attendance_id;
  if not found then raise exception 'Record not found' using errcode = 'P0002'; end if;
  select * into v_s from public.sessions where id = v_a.session_id;
  if not (public.is_admin() or (public.is_facilitator()
          and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.attendance set facilitator_verified_by = (select auth.uid()), facilitator_verified_at = now()
   where id = p_attendance_id and facilitator_verified_at is null
   returning * into v_row;
  if not found then v_row := v_a; end if;       -- already verified: nothing to do
  return v_row;
end $$;
revoke execute on function public.approve_attendance(uuid) from public, anon;
grant  execute on function public.approve_attendance(uuid) to authenticated;

-- ---------- D. Editing a session ----------
-- Title / activity type / late cut-off can change at any time. LOCATION, START TIME and CHECK-IN METHOD can only
-- change before the session starts and before anyone has a record in it (admins may override).
-- The client already can only update these columns (see catch-up migration, rule 7).
create function public.sessions_edit_guard() returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  if (new.location_id, new.starts_at, new.verification_method)
       is distinct from (old.location_id, old.starts_at, old.verification_method)
     and not public.is_admin()
     and (now() >= old.starts_at or exists (select 1 from public.attendance a where a.session_id = old.id)) then
    raise exception 'The location, start time and check-in method can only be changed before the session starts' using errcode = '22023';
  end if;
  if new.starts_at is distinct from old.starts_at then
    if new.open_ended then new.ends_at := public.end_of_day_cap(new.starts_at); end if;   -- keep the safety cap on the right day
    if new.starts_at - interval '5 minutes' > now() and not new.is_live then new.is_active := false; end if;   -- moved later: window not open yet
  end if;
  return new;
end $$;
create trigger sessions_edit_guard before update on public.sessions
  for each row execute function public.sessions_edit_guard();

-- ---------- E. Sessions close themselves ----------
-- Closes at the planned end (the 5-minute grace is gone: check-in already stops at ends_at), records absentees and
-- stamps closed_at. Also sweeps sessions that were closed by hand just before their planned end.
create or replace function public.close_finished_sessions() returns void language plpgsql security definer set search_path = 'public' as $$
declare r record;
begin
  for r in select id from public.sessions where is_active and ends_at <= now() loop
    begin
      perform public.fill_session_attendance(r.id);
      update public.sessions set is_active = false, closed_at = coalesce(closed_at, now()) where id = r.id;
    exception when others then
      raise warning 'close_finished_sessions: session % skipped: %', r.id, sqlerrm;   -- one bad session never blocks the rest
    end;
  end loop;
  for r in select id from public.sessions
            where not is_active and closed_at is not null
              and ends_at <= now() and ends_at >= now() - interval '10 minutes' loop
    begin
      perform public.fill_session_attendance(r.id);
    exception when others then
      raise warning 'close_finished_sessions (early-closed): session % skipped: %', r.id, sqlerrm;
    end;
  end loop;
end $$;

-- Safety net if pg_cron is slow or not running: the app calls this whenever a schedule page loads.
-- It only runs the same two idempotent jobs as cron, so any signed-in user may call it.
create function public.sweep_sessions() returns void language plpgsql security definer set search_path = 'public' as $$
begin
  perform public.open_due_sessions();
  perform public.close_finished_sessions();
end $$;
revoke execute on function public.sweep_sessions() from public, anon;
grant  execute on function public.sweep_sessions() to authenticated;

-- ---------- F. Sign-off locks the PAST only ----------
-- Bug: a manager could sign off a period that reached into the future (the page defaulted to the end of the month),
-- and the lock then stopped facilitators scheduling sessions on those future days.
-- Now: a sign-off may only cover days up to today. Everything after today (all upcoming sessions) stays open.
create or replace function public.sign_off_period(p_cohort uuid, p_start date, p_end date, p_note text default null)
returns public.signoffs language plpgsql security definer set search_path = 'public' as $$
declare v_open int; v_unverified int; v_row public.signoffs; r record;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  if p_end > (now() at time zone public.app_tz())::date then
    raise exception 'You can only sign off days up to today. Upcoming sessions stay open.' using errcode = '22023'; end if;
  if exists (select 1 from public.signoffs where cohort_id = p_cohort and revoked_at is null
             and period_start <= p_end and period_end >= p_start) then
    raise exception 'Part of this period is already signed off' using errcode = '22023'; end if;

  select count(*) into v_open from public.sessions s
   where s.cohort_id = p_cohort and now() < s.ends_at + interval '5 minutes'
     and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;
  if v_open > 0 then raise exception '% session(s) in this period have not finished', v_open using errcode = '22023'; end if;

  for r in select id from public.sessions s where s.cohort_id = p_cohort
           and (s.starts_at at time zone public.app_tz())::date between p_start and p_end loop
    perform public.fill_session_attendance(r.id);
  end loop;

  select count(*) into v_unverified from public.attendance a join public.sessions s on s.id = a.session_id
   where s.cohort_id = p_cohort and a.facilitator_verified_at is null
     and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;
  if v_unverified > 0 then
    raise exception '% attendance record(s) are not verified by a facilitator yet', v_unverified using errcode = '22023'; end if;

  update public.attendance a set locked_at = now()
   from public.sessions s where s.id = a.session_id and s.cohort_id = p_cohort
    and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;
  insert into public.signoffs (cohort_id, period_start, period_end, signed_by, note)
  values (p_cohort, p_start, p_end, (select auth.uid()), p_note) returning * into v_row;
  return v_row;
end $$;

-- Repair sign-offs made before this fix: trim each one to the day it was actually signed (that is all that was
-- verified and locked). A sign-off that started after its own signing day covered only the future: reopen it.
update public.signoffs
   set revoked_at = now(),
       revoke_reason = 'Auto-reopened: the period was entirely in the future (sign-offs may only cover days up to today)'
 where revoked_at is null and period_start > (signed_at at time zone public.app_tz())::date;
update public.signoffs
   set period_end = (signed_at at time zone public.app_tz())::date
 where revoked_at is null and period_end > (signed_at at time zone public.app_tz())::date;
