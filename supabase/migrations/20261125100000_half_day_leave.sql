-- =====================================================
-- Half-day leave: the learner comes to work for part of the day (for example, leaves early).
--   * leave_requests.half_day: one working day only (starts_on = ends_on), costing 0.5 of the balance.
--     working_days becomes numeric so it can hold 0.5.
--   * The learner can still check in that day (full-day leave blocks check-in). Sessions they miss are filled in with
--     the leave type's attendance status as usual ('on_leave', or 'absent' for Unpaid Leave).
--   * Leave days are not days worked, so a day with approved half-day leave counts as half a day worked.
--   * request_leave and record_leave take p_half_day (default false). Unpaid Leave can be recorded for a half day once
--     less than half a day of Annual Leave is left.
-- Mirrored in apps/web/local-backend (engine.ts leaveDaysWorked, rpc.ts leaveDaysFor / request_leave / record_leave / mark_attendance).
-- =====================================================

-- ---------- column changes (the views read working_days, so they are dropped first and recreated below) ----------
drop view if exists public.leave_balances;
drop view if exists public.leave_register;

alter table public.leave_requests alter column working_days type numeric(5,1);
alter table public.leave_requests add column if not exists half_day boolean not null default false;
alter table public.leave_requests add constraint leave_requests_half_day_check
  check (not half_day or (starts_on = ends_on and working_days = 0.5));
comment on column public.leave_requests.half_day is 'Half a day of leave on one working day; the learner works the rest of the day';

-- ---------- days worked: a day with approved half-day leave counts as half ----------
-- The balances view calls this, so authenticated may execute it, but only for themself (or staff who can read all).
create or replace function public.leave_days_worked_count(p_learner uuid)
returns numeric language sql stable security definer set search_path = 'public' as $$
  with w as (
    select distinct (s.starts_at at time zone public.app_tz())::date as day
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.learner_id = p_learner and a.status in ('present','late') and a.facilitator_verified_at is not null
      and (p_learner = (select auth.uid()) or public.can_read_all())
  )
  select count(*) - 0.5 * count(*) filter (where exists (
           select 1 from public.leave_requests r
            where r.learner_id = p_learner and r.status = 'approved' and r.half_day and r.starts_on = w.day))
  from w;
$$;
revoke execute on function public.leave_days_worked_count(uuid) from public, anon;
grant  execute on function public.leave_days_worked_count(uuid) to authenticated;

drop function if exists public.leave_days_worked(uuid);
create function public.leave_days_worked(p_learner uuid)
returns numeric language sql stable security definer set search_path = 'public' as $$
  select public.leave_days_worked_count(p_learner);   -- 0 for anyone else's learner
$$;
revoke execute on function public.leave_days_worked(uuid) from public, anon;
grant  execute on function public.leave_days_worked(uuid) to authenticated;

create or replace function public.leave_entitled_days(p_learner uuid, p_type uuid)
returns numeric language sql stable security definer set search_path = 'public' as $$
  select case when t.accrual_days_worked is null then t.annual_days
              else floor(public.leave_days_worked_count(p_learner) / t.accrual_days_worked) end
  from public.leave_types t where t.id = p_type;
$$;

-- ---------- check-in: only full-day leave blocks it (otherwise as 20261116100000) ----------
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
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates' using errcode = '22023'; end if;

  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if v_s.cohort_id <> v_p.cohort_id then raise exception 'This session is not for your cohort' using errcode = '42501'; end if;
  if not v_s.is_active or now() < v_s.starts_at - interval '5 minutes' or now() > v_s.ends_at then
    raise exception 'Check-in is not open for this session' using errcode = '22023'; end if;
  if v_s.verification_method = 'evidence' then
    raise exception 'This session is checked in with evidence (upload proof), not GPS' using errcode = '22023'; end if;
  if v_s.verification_method not in ('geofence','placement_site') then
    raise exception 'This session is verified by your facilitator, not by GPS' using errcode = '22023'; end if;
  v_day := (v_s.starts_at at time zone public.app_tz())::date;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status = 'approved' and not r.half_day
             and v_day between r.starts_on and r.ends_on) then
    raise exception 'You are on approved leave for this day' using errcode = '22023'; end if;
  if exists (select 1 from public.attendance a where a.session_id = p_session_id and a.learner_id = v_uid) then
    raise exception 'Attendance already recorded' using errcode = '23505'; end if;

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

  v_status := case when now() > v_s.starts_at + make_interval(mins => v_s.late_after_minutes) then 'late' else 'present' end;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used,
      marked_lat, marked_lng, distance_meters, loc_latitude, loc_longitude, loc_radius_meters)
  values (p_session_id, v_uid, v_status, 'rpc', v_s.verification_method, p_lat, p_lng, v_dist,
      v_loc.latitude, v_loc.longitude, v_loc.radius_meters)
  returning * into v_row;
  return v_row;
end $$;

-- ---------- request: optional half day (otherwise as 20261124120000) ----------
drop function if exists public.request_leave(uuid, date, date, text, text);
create function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null,
                                     p_half_day boolean default false)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd numeric; v_row public.leave_requests; v_expires date; v_year int;
begin
  if not public.is_learner() then raise exception 'Only learners can request leave' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
  if v_t.manager_only then raise exception 'Only a manager can record %', v_t.name using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  v_wd := public.working_days_between(p_start, p_end);
  if v_wd < 1 then raise exception 'The selected dates contain no working days' using errcode = '22023'; end if;
  if coalesce(p_half_day, false) then
    if p_start <> p_end then
      raise exception 'A half day is for one day only: the start and end date must be the same' using errcode = '22023'; end if;
    v_wd := 0.5;
  end if;
  if v_t.requires_attachment and p_attachment_path is null then raise exception 'A supporting document is required for this leave type' using errcode = '22023'; end if;
  if p_attachment_path is not null and split_part(p_attachment_path, '/', 1) <> v_uid::text then
    raise exception 'Invalid attachment path' using errcode = '22023'; end if;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status in ('pending','approved')
             and r.starts_on <= p_end and r.ends_on >= p_start) then
    raise exception 'You already have leave covering some of these dates' using errcode = '22023'; end if;
  if v_t.counts_against_balance and v_t.category = 'ordinary' then
    if v_t.accrual_days_worked is not null then
      v_expires := public.leave_expires_on(v_uid);
      if v_expires is not null and p_end > v_expires then
        raise exception '% must be taken by % (6 months after your cohort ends)', v_t.name, v_expires using errcode = '22023'; end if;
    end if;
    v_year := extract(year from p_start)::int;
    if public.leave_used_days(v_uid, p_type, v_year, array['approved','pending'])
       + public.leave_deducted_days(v_uid, p_type, v_year, p_start, p_end) + v_wd
       > public.leave_entitled_days(v_uid, p_type) then
      raise exception 'Not enough % left for this request', v_t.name using errcode = '22023'; end if;
  end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, half_day, reason, attachment_path)
  values (v_uid, p_type, p_start, p_end, v_wd, coalesce(p_half_day, false), p_reason, p_attachment_path) returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.request_leave(uuid, date, date, text, text, boolean) from public, anon;
grant  execute on function public.request_leave(uuid, date, date, text, text, boolean) to authenticated;

-- ---------- record (Unpaid Leave): optional half day (otherwise as 20261124110000) ----------
drop function if exists public.record_leave(uuid, uuid, date, date, text);
create function public.record_leave(p_learner uuid, p_type uuid, p_start date, p_end date, p_reason text default null,
                                    p_half_day boolean default false)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_t public.leave_types; v_after public.leave_types; v_name text; v_wd numeric; v_left numeric; v_row public.leave_requests;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
  if not v_t.manager_only then raise exception '% is requested by the learner, not recorded by a manager', v_t.name using errcode = '22023'; end if;
  select full_name into v_name from public.profiles where id = p_learner and role = 'learner';
  if not found then raise exception 'Learner not found' using errcode = 'P0002'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the dates' using errcode = '22023'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  v_wd := public.working_days_between(p_start, p_end);
  if v_wd < 1 then raise exception 'The selected dates contain no working days' using errcode = '22023'; end if;
  if coalesce(p_half_day, false) then
    if p_start <> p_end then
      raise exception 'A half day is for one day only: the start and end date must be the same' using errcode = '22023'; end if;
    v_wd := 0.5;
  end if;
  if exists (select 1 from public.leave_requests r where r.learner_id = p_learner and r.status in ('pending','approved')
             and r.starts_on <= p_end and r.ends_on >= p_start) then
    raise exception 'The learner already has leave covering some of these dates' using errcode = '22023'; end if;
  if v_t.only_after_type_id is not null then
    select * into v_after from public.leave_types where id = v_t.only_after_type_id and is_active;
    if found then
      v_left := public.leave_available_days(p_learner, v_after.id, extract(year from p_start)::int);
      if v_left >= least(1, v_wd) then
        raise exception '% still has % day(s) of %. % can only be recorded once it is used up.',
          coalesce(v_name, 'The learner'), v_left, v_after.name, v_t.name using errcode = '22023'; end if;
    end if;
  end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, half_day, reason, status, decided_by, decided_at)
  values (p_learner, p_type, p_start, p_end, v_wd, coalesce(p_half_day, false), p_reason, 'approved', (select auth.uid()), now())
  returning * into v_row;
  perform public.apply_leave_to_attendance(v_row.id);   -- does nothing for unpaid leave: its days stay 'absent'
  return v_row;
end $$;
revoke execute on function public.record_leave(uuid, uuid, date, date, text, boolean) from public, anon;
grant  execute on function public.record_leave(uuid, uuid, date, date, text, boolean) to authenticated;

-- ---------- views: as 20261124120000 / 20261116100000; half days count as half a day worked; register shows half_day ----------
create view public.leave_balances with (security_invoker = off) as
with l as (
  select p.id, p.full_name, (now() at time zone public.app_tz())::date as today,
         public.leave_days_worked_count(p.id) as worked,
         public.leave_expires_on(p.id) as expires_on
  from public.profiles p
  where p.role = 'learner' and (p.id = (select auth.uid()) or public.can_read_all())
)
select l.id as learner_id, l.full_name, t.id as leave_type_id, t.name, t.code, t.category, t.annual_days, t.accrual_days_worked,
       case when t.accrual_days_worked is null then extract(year from l.today)::int end as year,
       l.worked as days_worked,
       e.entitled as entitled_days,
       u.taken as taken_days,
       u.pending as pending_days,
       ab.absent as absent_days,
       greatest(0, ab.absent + u.taken - e.entitled) as unpaid_owed_days,
       case when x.expired then 0 else greatest(0, e.entitled - u.taken - ab.absent) end as remaining_days,
       case when t.accrual_days_worked is not null then l.expires_on end as expires_on,
       x.expired
from l cross join public.leave_types t
cross join lateral (select case when t.accrual_days_worked is null then t.annual_days
                                else floor(l.worked / t.accrual_days_worked) end as entitled) e
cross join lateral (select coalesce(sum(r.working_days) filter (where r.status = 'approved'), 0) as taken,
                           coalesce(sum(r.working_days) filter (where r.status = 'pending'), 0)  as pending
                      from public.leave_requests r
                     where r.learner_id = l.id and r.leave_type_id = t.id
                       and (t.accrual_days_worked is not null or extract(year from r.starts_on) = extract(year from l.today))) u
cross join lateral (select public.leave_deducted_days(l.id, t.id, extract(year from l.today)::int) as absent) ab
cross join lateral (select coalesce(t.accrual_days_worked is not null and l.expires_on is not null and l.today > l.expires_on, false) as expired) x
where t.is_active and not t.manager_only;

create view public.leave_register with (security_invoker = off) as
select r.id, r.learner_id, p.full_name, p.cohort_id, t.name as leave_type, t.code, t.category,
       r.starts_on, r.ends_on, r.working_days, r.half_day
from public.leave_requests r
join public.leave_types t on t.id = r.leave_type_id
join public.profiles p on p.id = r.learner_id
where r.status = 'approved' and (r.learner_id = (select auth.uid()) or public.can_read_all());

revoke all on public.leave_balances, public.leave_register from anon, authenticated;
grant select on public.leave_balances, public.leave_register to authenticated;
