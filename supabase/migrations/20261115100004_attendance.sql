-- =====================================================
-- 4. The core purpose: attendance
-- NO direct writes from the API. Every change goes through a
-- SECURITY DEFINER function, and every change is audited.
-- =====================================================

create function public.app_tz() returns text language sql immutable as $$ select 'Africa/Johannesburg' $$;

create function public.haversine_m(lat1 double precision, lng1 double precision,
                                   lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 6371000 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

-- WIL: where a learner is placed (host employer) for a date range
create table public.learner_placements (
  id          uuid primary key default gen_random_uuid(),
  learner_id  uuid not null references public.profiles(id)  on delete cascade,
  location_id uuid not null references public.locations(id) on delete restrict,
  starts_on   date not null,
  ends_on     date not null,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index learner_placements_learner_idx  on public.learner_placements (learner_id, starts_on);
create index learner_placements_location_idx on public.learner_placements (location_id);
alter table public.learner_placements enable row level security;
create policy placements_read on public.learner_placements for select to authenticated
  using (learner_id = (select auth.uid()) or (select public.is_staff()) or (select public.can_read_all()));
create policy placements_manage on public.learner_placements for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
revoke all on public.learner_placements from anon, authenticated;
grant select, insert, update, delete on public.learner_placements to authenticated;

create table public.attendance (
  id                      uuid primary key default gen_random_uuid(),
  session_id              uuid not null references public.sessions(id) on delete cascade,
  learner_id              uuid not null references public.profiles(id) on delete restrict,
  status                  text not null check (status in ('present','late','absent','on_leave')),
  marked_at               timestamptz not null default now(),
  source                  text not null default 'rpc' check (source in ('rpc','staff','system')),
  verification_method_used text check (verification_method_used in ('geofence','placement_site','evidence','manual','system')),
  marked_lat              double precision,
  marked_lng              double precision,
  distance_meters         double precision,
  loc_latitude            double precision,   -- snapshot of the site at check-in time
  loc_longitude           double precision,
  loc_radius_meters       int,
  evidence_path           text,
  note                    text,
  facilitator_verified_by uuid references public.profiles(id) on delete set null,
  facilitator_verified_at timestamptz,
  locked_at               timestamptz,
  unique (session_id, learner_id)             -- one record per learner per session
);
create index attendance_learner_idx on public.attendance (learner_id);
create index attendance_session_idx on public.attendance (session_id);

alter table public.attendance enable row level security;
create policy attendance_select on public.attendance for select to authenticated using (
  learner_id = (select auth.uid())
  or (select public.can_read_all())
  or exists (select 1 from public.sessions s where s.id = attendance.session_id
             and (s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(s.cohort_id)))
);
revoke all on public.attendance from anon, authenticated;
grant select on public.attendance to authenticated;   -- no insert/update/delete: RPCs only

-- ---------- append-only audit trail ----------
create table public.attendance_events (
  id            bigint generated always as identity primary key,
  attendance_id uuid not null,
  session_id    uuid not null,
  learner_id    uuid not null,
  actor_id      uuid,
  from_status   text,
  to_status     text not null,
  source        text not null,
  reason        text,
  created_at    timestamptz not null default now()
);
create index attendance_events_att_idx on public.attendance_events (attendance_id, created_at);
alter table public.attendance_events enable row level security;
create policy attendance_events_read on public.attendance_events for select to authenticated
  using (learner_id = (select auth.uid()) or (select public.can_read_all()));
revoke all on public.attendance_events from anon, authenticated;
grant select on public.attendance_events to authenticated;

create function public.forbid_modify() returns trigger language plpgsql set search_path = 'public' as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger attendance_events_append_only before update or delete on public.attendance_events
  for each row execute function public.forbid_modify();

create function public.attendance_before_insert() returns trigger language plpgsql set search_path = 'public' as $$
begin new.marked_at := now(); return new; end $$;   -- timestamps are server-set, never client-set
create trigger attendance_before_insert before insert on public.attendance
  for each row execute function public.attendance_before_insert();

create function public.attendance_guard() returns trigger language plpgsql set search_path = 'public' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Attendance records cannot be deleted' using errcode = '42501';
  end if;
  if old.locked_at is not null and coalesce(current_setting('app.unlocking', true), '') <> 'on' then
    raise exception 'This attendance record is locked (period signed off)' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger attendance_guard before update or delete on public.attendance
  for each row execute function public.attendance_guard();

create function public.log_attendance_event() returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status
     or new.facilitator_verified_at is distinct from old.facilitator_verified_at then
    insert into public.attendance_events (attendance_id, session_id, learner_id, actor_id, from_status, to_status, source, reason)
    values (new.id, new.session_id, new.learner_id, (select auth.uid()),
            case when tg_op = 'UPDATE' then old.status end, new.status, new.source,
            case when tg_op = 'UPDATE' and new.status is not distinct from old.status then 'verified by facilitator'
                 else new.note end);
  end if;
  return null;
end $$;
create trigger attendance_log_event after insert or update on public.attendance
  for each row execute function public.log_attendance_event();

-- =====================================================
-- RPC: learner check-in (GPS maths happens HERE, not in React)
-- =====================================================
create function public.mark_attendance(p_session_id uuid, p_lat double precision, p_lng double precision)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare
  v_uid uuid := (select auth.uid());
  v_p record; v_s public.sessions; v_loc public.locations; v_row public.attendance;
  v_dist double precision; v_status text;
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
  if v_s.verification_method not in ('geofence','placement_site') then
    raise exception 'This session is verified by your facilitator, not by GPS' using errcode = '22023'; end if;
  if exists (select 1 from public.attendance a where a.session_id = p_session_id and a.learner_id = v_uid) then
    raise exception 'Attendance already recorded' using errcode = '23505'; end if;

  if v_s.verification_method = 'geofence' then
    select * into v_loc from public.locations where id = v_s.location_id;
  else  -- placement_site: check against the learner's OWN host employer
    select l.* into v_loc from public.learner_placements lp
      join public.locations l on l.id = lp.location_id
     where lp.learner_id = v_uid
       and (v_s.starts_at at time zone public.app_tz())::date between lp.starts_on and lp.ends_on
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

-- =====================================================
-- RPC: facilitator marks/corrects a learner (evidence or manual) WITH a reason
-- =====================================================
create function public.staff_mark_attendance(p_session_id uuid, p_learner_id uuid, p_status text,
                                             p_method text, p_reason text, p_evidence_path text default null)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_row public.attendance;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_facilitator() and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_status not in ('present','late','absent','on_leave') then raise exception 'Invalid status' using errcode = '22023'; end if;
  if p_method not in ('evidence','manual') then raise exception 'Method must be evidence or manual' using errcode = '22023'; end if;
  if length(trim(coalesce(p_reason,''))) < 10 then raise exception 'A reason of at least 10 characters is required' using errcode = '22023'; end if;
  if p_method = 'evidence' and p_evidence_path is null then raise exception 'Evidence file is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_learner_id and role = 'learner' and cohort_id = v_s.cohort_id) then
    raise exception 'Learner is not in this session''s cohort' using errcode = '22023'; end if;

  insert into public.attendance (session_id, learner_id, status, source, verification_method_used, note, evidence_path)
  values (p_session_id, p_learner_id, p_status, 'staff', p_method, p_reason, p_evidence_path)
  on conflict (session_id, learner_id) do update
    set status = excluded.status, source = 'staff', verification_method_used = excluded.verification_method_used,
        note = excluded.note, evidence_path = coalesce(excluded.evidence_path, public.attendance.evidence_path),
        facilitator_verified_by = null, facilitator_verified_at = null   -- a change needs re-verification
  returning * into v_row;
  return v_row;
end $$;

revoke execute on function public.mark_attendance(uuid, double precision, double precision),
  public.staff_mark_attendance(uuid, uuid, text, text, text, text) from public, anon;
grant  execute on function public.mark_attendance(uuid, double precision, double precision),
  public.staff_mark_attendance(uuid, uuid, text, text, text, text) to authenticated;
