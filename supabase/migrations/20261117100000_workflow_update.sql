-- =====================================================
-- 20261117100000  Workflow update
--  A. Verification only for exceptions (GPS / system / facilitator-made rows are auto-verified)
--     + verify_sessions(): approve many sessions in one call
--  B. Optional session length: facilitator ends the session manually (sessions.open_ended)
--  C. Locations: facilitators can add (and edit their own); managers/admins keep full control
-- Never edit this file once pushed: write a new migration instead.
-- =====================================================

-- ---------- A. Auto-verification: ONE rule, in ONE place ----------
-- A row needs a facilitator's review only when a LEARNER claims presence outside the geofence:
--   source = 'rpc' AND verification_method_used = 'evidence' AND status in (present, late).
-- Everything else is verified the moment it is written:
--   GPS check-ins (the database already proved the distance), system absences / leave rows,
--   and any row the facilitator wrote themselves (staff_mark_attendance).
create function public.attendance_auto_verify() returns trigger language plpgsql set search_path = 'public' as $$
begin
  if new.facilitator_verified_at is null
     and not (new.source = 'rpc' and new.verification_method_used = 'evidence' and new.status in ('present','late')) then
    new.facilitator_verified_at := now();
    if new.source = 'staff' then
      new.facilitator_verified_by := coalesce(new.facilitator_verified_by, (select auth.uid()));
    end if;
  end if;
  return new;
end $$;
-- name sorts before attendance_before_insert / attendance_guard / attendance_signoff_lock
create trigger attendance_auto_verify before insert or update on public.attendance
  for each row execute function public.attendance_auto_verify();

-- audit text for a verification-only change (was "verified by facilitator", now accurate for auto-verification too)
create or replace function public.log_attendance_event() returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status
     or new.facilitator_verified_at is distinct from old.facilitator_verified_at then
    insert into public.attendance_events (attendance_id, session_id, learner_id, actor_id, from_status, to_status, source, reason)
    values (new.id, new.session_id, new.learner_id, (select auth.uid()),
            case when tg_op = 'UPDATE' then old.status end, new.status, new.source,
            case when tg_op = 'UPDATE' and new.status is not distinct from old.status then 'verification recorded'
                 else new.note end);
  end if;
  return null;
end $$;

-- existing unlocked rows: everything except learner-submitted evidence is now considered verified
update public.attendance set facilitator_verified_at = now()
 where facilitator_verified_at is null and locked_at is null
   and not (source = 'rpc' and verification_method_used = 'evidence' and status in ('present','late'));

-- approve the pending exceptions of MANY sessions at once (facilitator's "verify everything at the end")
create function public.verify_sessions(p_session_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v_id uuid; v_s public.sessions; v_n int; v_done int := 0; v_skipped int := 0; v_rows int := 0;
begin
  if coalesce(array_length(p_session_ids, 1), 0) > 200 then
    raise exception 'Too many sessions in one request (max 200)' using errcode = '22023'; end if;
  foreach v_id in array coalesce(p_session_ids, '{}') loop
    select * into v_s from public.sessions where id = v_id;
    if not found then continue; end if;
    if not (public.is_admin() or (public.is_facilitator()
            and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
      raise exception 'Not allowed' using errcode = '42501'; end if;
    -- sessions still running, or already signed off, are skipped (never an error for the whole batch)
    if now() < v_s.ends_at or public.is_period_signed(v_s.cohort_id, (v_s.starts_at at time zone public.app_tz())::date) then
      v_skipped := v_skipped + 1; continue; end if;
    perform public.fill_session_attendance(v_id);
    update public.attendance set facilitator_verified_by = (select auth.uid()), facilitator_verified_at = now()
     where session_id = v_id and facilitator_verified_at is null;
    get diagnostics v_n = row_count;
    v_rows := v_rows + v_n; v_done := v_done + 1;
  end loop;
  return jsonb_build_object('sessions_done', v_done, 'sessions_skipped', v_skipped, 'records_verified', v_rows);
end $$;
revoke execute on function public.verify_sessions(uuid[]) from public, anon;
grant  execute on function public.verify_sessions(uuid[]) to authenticated;

-- ---------- B. Optional session length ----------
-- open_ended = no planned end time. ends_at then holds a SAFETY CAP (midnight SAST at the end of the day),
-- so a forgotten session still closes by itself and records absentees. The facilitator ends it with
-- set_session_window(id, false), which moves ends_at to "now".
alter table public.sessions add column open_ended boolean not null default false;

create function public.end_of_day_cap(p_ts timestamptz) returns timestamptz language sql stable set search_path = 'public' as $$
  select ((date_trunc('day', p_ts at time zone public.app_tz()) + interval '1 day') at time zone public.app_tz());
$$;

create or replace function public.create_sessions(p_rows jsonb)
returns setof public.sessions language sql security invoker set search_path = 'public' as $$
  insert into public.sessions (cohort_id, location_id, facilitator_id, title, activity_type,
                               verification_method, starts_at, ends_at, open_ended)
  select r.cohort_id, r.location_id, (select auth.uid()), r.title,
         coalesce(r.activity_type,'other'), coalesce(r.verification_method,'geofence'),
         r.starts_at,
         case when coalesce(r.open_ended, false) then public.end_of_day_cap(r.starts_at) else r.ends_at end,
         coalesce(r.open_ended, false)
  from jsonb_to_recordset(p_rows) as r(cohort_id uuid, location_id uuid, title text,
         activity_type text, verification_method text, starts_at timestamptz, ends_at timestamptz, open_ended boolean)
  where jsonb_array_length(p_rows) <= 200
  returning *;
$$;

-- live (drop-in) session: p_minutes NULL = "until I end it"
drop function public.start_live_session(uuid, uuid, text, text, int);
create function public.start_live_session(p_cohort uuid, p_location uuid, p_title text,
                                          p_activity text default 'other', p_minutes int default null)
returns public.sessions language sql security invoker set search_path = 'public' as $$
  insert into public.sessions (cohort_id, location_id, facilitator_id, title, activity_type,
                               starts_at, ends_at, is_active, is_live, open_ended)
  values (p_cohort, p_location, (select auth.uid()), p_title, p_activity,
          now(),
          case when p_minutes is null then public.end_of_day_cap(now())
               else now() + make_interval(mins => least(greatest(p_minutes, 15), 600)) end,
          true, true, p_minutes is null)
  returning *;
$$;
revoke execute on function public.start_live_session(uuid, uuid, text, text, int) from public, anon;
grant  execute on function public.start_live_session(uuid, uuid, text, text, int) to authenticated;

create or replace function public.set_session_window(p_session_id uuid, p_open boolean)
returns public.sessions language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_row public.sessions;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_facilitator()
          and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.sessions set
         is_active = p_open,
         closed_at = case when p_open then null else now() end,
         -- ending a live / open-ended session ends it NOW (so it can be approved straight away);
         -- re-opening an open-ended one restores the end-of-day cap so check-in works again
         ends_at   = case
                       when not p_open and (is_live or open_ended) then greatest(least(ends_at, now()), starts_at + interval '1 minute')
                       when p_open and open_ended then public.end_of_day_cap(starts_at)
                       else ends_at end
   where id = p_session_id returning * into v_row;
  return v_row;
end $$;

-- ---------- C. Locations: facilitators may add (and edit their own); radius capped at 500 m for them ----------
alter table public.locations add column created_by uuid references public.profiles(id) on delete set null default auth.uid();
create index locations_created_by_idx on public.locations (created_by);

drop policy locations_manage on public.locations;
create policy locations_insert on public.locations for insert to authenticated with check (
  (select public.is_manager())
  or (public.is_facilitator() and created_by = (select auth.uid()) and radius_meters <= 500));
create policy locations_update on public.locations for update to authenticated
  using      ((select public.is_manager()) or (public.is_facilitator() and created_by = (select auth.uid())))
  with check ((select public.is_manager())
              or (public.is_facilitator() and created_by = (select auth.uid()) and radius_meters <= 500));
-- delete: managers/admins only. A location used by sessions, attendance or placements is refused by
-- the foreign keys (deactivate it instead).
create policy locations_delete on public.locations for delete to authenticated using ((select public.is_manager()));

-- ---------- D. Absentees for sessions the facilitator ended by hand ----------
-- Before: only still-OPEN sessions were swept, so a manually ended session never got its absent rows
-- until someone verified it. Now: (1) ending an already-finished session records absentees immediately,
-- (2) cron also sweeps windows closed early once their planned end has passed. fill_session_attendance is
-- idempotent (on conflict do nothing), so repeated sweeps are harmless.
create or replace function public.set_session_window(p_session_id uuid, p_open boolean)
returns public.sessions language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_row public.sessions;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_facilitator()
          and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.sessions set
         is_active = p_open,
         closed_at = case when p_open then null else now() end,
         ends_at   = case
                       when not p_open and (is_live or open_ended) then greatest(least(ends_at, now()), starts_at + interval '1 minute')
                       when p_open and open_ended then public.end_of_day_cap(starts_at)
                       else ends_at end
   where id = p_session_id returning * into v_row;
  if not p_open and v_row.ends_at <= now() then
    perform public.fill_session_attendance(p_session_id);
  end if;
  return v_row;
end $$;

create or replace function public.close_finished_sessions() returns void language plpgsql security definer set search_path = 'public' as $$
declare r record;
begin
  for r in select id from public.sessions
            where is_active and ((not is_live and ends_at + interval '5 minutes' < now()) or (is_live and ends_at < now())) loop
    begin
      perform public.fill_session_attendance(r.id);
      update public.sessions set is_active = false, closed_at = now() where id = r.id;
    exception when others then
      raise warning 'close_finished_sessions: session % skipped: %', r.id, sqlerrm;
    end;
  end loop;
  for r in select id from public.sessions
            where not is_active and closed_at is not null
              and ends_at + interval '5 minutes' < now() and ends_at + interval '5 minutes' >= now() - interval '15 minutes' loop
    begin
      perform public.fill_session_attendance(r.id);
    exception when others then
      raise warning 'close_finished_sessions (early-closed): session % skipped: %', r.id, sqlerrm;
    end;
  end loop;
end $$;
