-- Remote check-in uses the regular session window and attendance rules without collecting GPS.
alter table public.sessions drop constraint sessions_verification_method_check;
alter table public.sessions add constraint sessions_verification_method_check
  check (verification_method in ('geofence', 'placement_site', 'evidence', 'manual', 'remote'));
alter table public.sessions alter column location_id drop not null;
alter table public.sessions add constraint sessions_location_required_check
  check (location_id is not null or verification_method = 'remote');

alter table public.attendance drop constraint attendance_verification_method_used_check;
alter table public.attendance add constraint attendance_verification_method_used_check
  check (verification_method_used in ('geofence', 'placement_site', 'evidence', 'manual', 'system', 'remote'));

create or replace function public.attendance_auto_verify() returns trigger language plpgsql set search_path = 'public' as $$
begin
  if new.facilitator_verified_at is null
     and not (new.source = 'rpc' and new.verification_method_used in ('evidence', 'remote') and new.status in ('present','late')) then
    new.facilitator_verified_at := now();
    if new.source = 'staff' then
      new.facilitator_verified_by := coalesce(new.facilitator_verified_by, (select auth.uid()));
    end if;
  end if;
  return new;
end $$;

create or replace function public.mark_attendance(p_session_id uuid, p_lat double precision, p_lng double precision)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare
  v_uid uuid := (select auth.uid());
  v_p record; v_s public.sessions; v_loc public.locations; v_row public.attendance;
  v_dist double precision; v_status text; v_day date;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select role, cohort_id, is_active into v_p from public.profiles where id = v_uid;
  if not found or not v_p.is_active then raise exception 'Profile missing or inactive' using errcode = '42501'; end if;
  if v_p.role <> 'learner' then raise exception 'Only learners can check in' using errcode = '42501'; end if;
  if v_p.cohort_id is null then raise exception 'You are not assigned to a cohort' using errcode = '22023'; end if;
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if v_s.cohort_id <> v_p.cohort_id then raise exception 'This session is not for your cohort' using errcode = '42501'; end if;
  if not v_s.is_active or now() < v_s.starts_at - interval '5 minutes' or now() > v_s.ends_at then
    raise exception 'Check-in is not open for this session' using errcode = '22023'; end if;
  if v_s.verification_method = 'evidence' then
    raise exception 'This session is checked in with evidence (upload proof), not GPS' using errcode = '22023'; end if;
  if v_s.verification_method not in ('geofence','placement_site','remote') then
    raise exception 'This session is verified by your facilitator, not by GPS' using errcode = '22023'; end if;
  v_day := (v_s.starts_at at time zone public.app_tz())::date;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status = 'approved'
             and v_day between r.starts_on and r.ends_on) then
    raise exception 'You are on approved leave for this day' using errcode = '22023'; end if;
  if exists (select 1 from public.attendance a where a.session_id = p_session_id and a.learner_id = v_uid) then
    raise exception 'Attendance already recorded' using errcode = '23505'; end if;

  if v_s.verification_method <> 'remote' then
    if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      raise exception 'Invalid coordinates' using errcode = '22023'; end if;
    if v_s.verification_method = 'geofence' then
      select * into v_loc from public.locations where id = v_s.location_id;
    else
      select l.* into v_loc from public.learner_placements lp
        join public.locations l on l.id = lp.location_id
       where lp.learner_id = v_uid and v_day between lp.starts_on and lp.ends_on
       order by lp.starts_on desc limit 1;
      if not found then raise exception 'No placement site is registered for you on this date. Ask your facilitator.' using errcode = '22023'; end if;
    end if;

    v_dist := public.haversine_m(p_lat, p_lng, v_loc.latitude, v_loc.longitude);
    if v_dist > v_loc.radius_meters then
      raise exception 'You are % m from the site (max % m)', round(v_dist)::text, v_loc.radius_meters::text using errcode = '22023';
    end if;
  else
    p_lat := null;
    p_lng := null;
  end if;

  v_status := case when now() > v_s.starts_at + make_interval(mins => v_s.late_after_minutes) then 'late' else 'present' end;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used,
      marked_lat, marked_lng, distance_meters, loc_latitude, loc_longitude, loc_radius_meters)
  values (p_session_id, v_uid, v_status, 'rpc', v_s.verification_method, p_lat, p_lng, v_dist,
      v_loc.latitude, v_loc.longitude, v_loc.radius_meters)
  returning * into v_row;
  return v_row;
end $$;
