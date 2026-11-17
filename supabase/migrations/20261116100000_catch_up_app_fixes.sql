-- Catch-up migration: brings a database built from migrations ...100001-100008 (+ the manual
-- 20261116093459 "leave_types.code" patch) up to what the React app expects.
-- Adds: profiles.joined_on / exit_on / consented_at, sessions.closed_at, leave_types.code (NOT NULL),
--       beta_feedback, leave_register view, and the functions accept_consent, register_rows,
--       set_session_window, submit_evidence (+ updated mark_attendance, decide_leave, fill_session_attendance,
--       open/close_finished_sessions, admin_update_profile, sessions grants/locks).
-- Put this file in supabase/migrations/ and run: supabase db reset
-- =====================================================
-- 9. Fixes found in review of the FMID schema + gaps found in the failed build.
--    (New migration on purpose: never edit a migration once it may have been pushed.)
-- =====================================================

-- ---------- 9a. Learners who join or leave mid-programme ----------
alter table public.profiles
  add column if not exists joined_on    date,          -- no absences before this date
  add column if not exists exit_on      date,          -- no absences after this date
  add column if not exists consented_at timestamptz;   -- POPIA notice accepted

create or replace function public.admin_update_profile(p_id uuid, p_patch jsonb)
returns public.profiles language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_old public.profiles; v_row public.profiles;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k
             where k not in ('role','cohort_id','is_active','joined_on','exit_on')) then
    raise exception 'Unknown field in patch' using errcode = '22023'; end if;
  if not public.is_admin() and (p_patch ? 'role' or p_patch ? 'is_active') then
    raise exception 'Only admins can change role or status' using errcode = '42501'; end if;
  if p_id = v_uid and (p_patch ? 'role' or p_patch ? 'is_active') then
    raise exception 'You cannot change your own role or status' using errcode = '42501'; end if;
  select * into v_old from public.profiles where id = p_id;
  if not found then raise exception 'User not found' using errcode = 'P0002'; end if;

  update public.profiles set
    role           = coalesce(p_patch->>'role', role),
    cohort_id      = case when p_patch ? 'cohort_id' then nullif(p_patch->>'cohort_id','')::uuid else cohort_id end,
    is_active      = coalesce((p_patch->>'is_active')::boolean, is_active),
    deactivated_at = case when p_patch ? 'is_active'
                          then case when (p_patch->>'is_active')::boolean then null else now() end
                          else deactivated_at end,
    -- moving a learner into a cohort starts their obligation TODAY unless a date is given
    joined_on      = case when p_patch ? 'joined_on' then nullif(p_patch->>'joined_on','')::date
                          when p_patch ? 'cohort_id'
                               and nullif(p_patch->>'cohort_id','')::uuid is distinct from v_old.cohort_id
                               then case when nullif(p_patch->>'cohort_id','') is null then null
                                         else (now() at time zone public.app_tz())::date end
                          else joined_on end,
    exit_on        = case when p_patch ? 'exit_on' then nullif(p_patch->>'exit_on','')::date else exit_on end
  where id = p_id returning * into v_row;
  return v_row;
end $$;

-- Absences are only generated inside a learner's joined_on .. exit_on window
create or replace function public.fill_session_attendance(p_session_id uuid)
returns int language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_n int; v_day date;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then return 0; end if;
  v_day := (v_s.starts_at at time zone public.app_tz())::date;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used)
  select v_s.id, p.id,
         case when exists (select 1 from public.leave_requests r
                           where r.learner_id = p.id and r.status = 'approved'
                             and v_day between r.starts_on and r.ends_on)
              then 'on_leave' else 'absent' end,
         'system', 'system'
  from public.profiles p
  where p.cohort_id = v_s.cohort_id and p.role = 'learner' and p.is_active
    and (p.joined_on is null or v_day >= p.joined_on)
    and (p.exit_on   is null or v_day <= p.exit_on)
  on conflict (session_id, learner_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------- 9b. Sessions: close marker, safer deletes, controlled window toggling ----------
alter table public.sessions add column if not exists closed_at timestamptz;

-- a session that ran keeps its records: no cascade delete into the audited table
alter table public.attendance drop constraint attendance_session_id_fkey;
alter table public.attendance add constraint attendance_session_id_fkey
  foreign key (session_id) references public.sessions(id) on delete restrict;

create function public.sessions_delete_lock() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  if public.is_period_signed(old.cohort_id, (old.starts_at at time zone public.app_tz())::date) then
    raise exception 'This period has been signed off and is locked' using errcode = '42501'; end if;
  return old;
end $$;
create trigger sessions_delete_lock before delete on public.sessions
  for each row execute function public.sessions_delete_lock();

-- Clients may edit the plan of a session, but NOT its check-in window (is_active / is_live / closed_at)
revoke update on public.sessions from authenticated;
grant update (title, activity_type, verification_method, location_id, starts_at, ends_at, late_after_minutes)
  on public.sessions to authenticated;

create function public.set_session_window(p_session_id uuid, p_open boolean)
returns public.sessions language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_row public.sessions;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_facilitator()
          and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  -- ending a live drop-in session also ends it "now", so it can be verified straight away
  update public.sessions set is_active = p_open,
         closed_at = case when p_open then null else now() end,
         ends_at   = case when not p_open and is_live then least(ends_at, now()) else ends_at end
   where id = p_session_id returning * into v_row;
  return v_row;
end $$;

create or replace function public.open_due_sessions() returns void language sql security definer set search_path = 'public' as $$
  update public.sessions set is_active = true
  where not is_active and closed_at is null and not is_live
    and starts_at - interval '5 minutes' <= now() and ends_at > now();
$$;

create or replace function public.close_finished_sessions() returns void language plpgsql security definer set search_path = 'public' as $$
declare r record;
begin
  for r in select id from public.sessions where is_active and not is_live and ends_at + interval '5 minutes' < now()
           or (is_active and is_live and ends_at < now()) loop
    begin
      perform public.fill_session_attendance(r.id);
      update public.sessions set is_active = false, closed_at = now() where id = r.id;
    exception when others then
      raise warning 'close_finished_sessions: session % skipped: %', r.id, sqlerrm;
    end;
  end loop;
end $$;

-- ---------- 9c. Check-in: respect approved leave; learner self-submitted evidence ----------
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
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status = 'approved'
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

-- Learner uploads proof (e.g. exam confirmation) to evidence/<own id>/..., then calls this.
-- The row is 'present' but stays UNVERIFIED until the facilitator verifies the session.
create function public.submit_evidence(p_session_id uuid, p_evidence_path text)
returns public.attendance language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_p record; v_s public.sessions; v_row public.attendance;
begin
  select role, cohort_id, is_active into v_p from public.profiles where id = v_uid;
  if not found or not v_p.is_active or v_p.role <> 'learner' then
    raise exception 'Only active learners can submit evidence' using errcode = '42501'; end if;
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if v_s.cohort_id is distinct from v_p.cohort_id then raise exception 'This session is not for your cohort' using errcode = '42501'; end if;
  if v_s.verification_method <> 'evidence' then raise exception 'This session does not use evidence' using errcode = '22023'; end if;
  if not v_s.is_active or now() > v_s.ends_at + interval '1 day' then
    raise exception 'Check-in is not open for this session' using errcode = '22023'; end if;
  if p_evidence_path is null or split_part(p_evidence_path, '/', 1) <> v_uid::text then
    raise exception 'Evidence must be uploaded to your own folder' using errcode = '22023'; end if;
  if exists (select 1 from public.attendance a where a.session_id = p_session_id and a.learner_id = v_uid) then
    raise exception 'Attendance already recorded' using errcode = '23505'; end if;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used, evidence_path)
  values (p_session_id, v_uid, 'present', 'rpc', 'evidence', p_evidence_path)
  returning * into v_row;
  return v_row;
end $$;

-- ---------- 9d. Leave: codes, retroactive leave fixes the register, POPIA-friendly reads ----------
alter table public.leave_types add column if not exists code text;
update public.leave_types set code = 'L' where code is null;
alter table public.leave_types alter column code set default 'L', alter column code set not null;

create or replace function public.decide_leave(p_id uuid, p_decision text, p_note text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_t public.leave_types; v_row public.leave_requests; v_cohort uuid;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into v_r from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_r.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  select * into v_t from public.leave_types where id = v_r.leave_type_id;
  if p_decision = 'approved' and v_t.counts_against_balance and v_t.category = 'ordinary'
     and public.leave_used_days(v_r.learner_id, v_r.leave_type_id, extract(year from v_r.starts_on)::int, array['approved']) + v_r.working_days > v_t.annual_days then
    raise exception 'Approving this would exceed the learner''s balance' using errcode = '22023'; end if;
  update public.leave_requests set status = p_decision, decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_id returning * into v_row;

  if p_decision = 'approved' then
    -- retroactive leave: sessions already auto-marked 'absent' in the leave window become 'on_leave'
    -- (never touches present/late rows, never touches signed-off periods)
    select cohort_id into v_cohort from public.profiles where id = v_r.learner_id;
    update public.attendance a
       set status = 'on_leave', source = 'system', verification_method_used = 'system', note = 'Approved leave',
           facilitator_verified_by = null, facilitator_verified_at = null
      from public.sessions s
     where s.id = a.session_id and a.learner_id = v_r.learner_id and a.status = 'absent' and a.locked_at is null
       and s.cohort_id = v_cohort
       and (s.starts_at at time zone public.app_tz())::date between v_r.starts_on and v_r.ends_on
       and not public.is_period_signed(s.cohort_id, (s.starts_at at time zone public.app_tz())::date);
  end if;
  return v_row;
end $$;

-- Only the learner and managers/admins can read leave rows (reason + medical documents are POPIA-sensitive).
drop policy leave_requests_read on public.leave_requests;
create policy leave_requests_read on public.leave_requests for select to authenticated
  using (learner_id = (select auth.uid()) or (select public.is_manager()));

-- Balances: read-only summaries, own rows or management/DEDAT. No reasons, no documents.
drop view public.leave_balances;
create view public.leave_balances with (security_invoker = off) as
select p.id as learner_id, p.full_name, t.id as leave_type_id, t.name, t.code, t.category, t.annual_days,
       extract(year from current_date)::int as year,
       coalesce(sum(r.working_days) filter (where r.status = 'approved' and extract(year from r.starts_on) = extract(year from current_date)), 0) as taken_days,
       coalesce(sum(r.working_days) filter (where r.status = 'pending'  and extract(year from r.starts_on) = extract(year from current_date)), 0) as pending_days,
       t.annual_days - coalesce(sum(r.working_days) filter (where r.status = 'approved' and extract(year from r.starts_on) = extract(year from current_date)), 0) as remaining_days
from public.profiles p cross join public.leave_types t
left join public.leave_requests r on r.learner_id = p.id and r.leave_type_id = t.id
where p.role = 'learner' and t.is_active
  and (p.id = (select auth.uid()) or public.can_read_all())
group by p.id, t.id;

-- Approved leave only (no reason/notes): what DEDAT needs for the register and the leave report
create view public.leave_register with (security_invoker = off) as
select r.id, r.learner_id, p.full_name, p.cohort_id, t.name as leave_type, t.code, t.category,
       r.starts_on, r.ends_on, r.working_days
from public.leave_requests r
join public.leave_types t on t.id = r.leave_type_id
join public.profiles p on p.id = r.learner_id
where r.status = 'approved' and (r.learner_id = (select auth.uid()) or public.can_read_all());

revoke all on public.leave_balances, public.leave_register from anon, authenticated;
grant select on public.leave_balances, public.leave_register to authenticated;

-- ---------- 9e. DEDAT can open evidence files it can already see referenced ----------
create policy evidence_select_audit on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (select public.can_read_all()));

-- ---------- 9f. Register data in ONE call (no 300-id URLs from the browser) ----------
-- SECURITY INVOKER: RLS still decides which rows each role can see.
create function public.register_rows(p_cohort uuid, p_start date, p_end date)
returns table (learner_id uuid, full_name text, session_id uuid, session_date date, starts_at timestamptz,
               title text, activity_type text, status text, verification_method_used text,
               verified boolean, locked boolean)
language sql stable security invoker set search_path = 'public' as $$
  select p.id, p.full_name, s.id, (s.starts_at at time zone public.app_tz())::date, s.starts_at,
         s.title, s.activity_type, a.status, a.verification_method_used,
         a.facilitator_verified_at is not null, a.locked_at is not null
  from public.sessions s
  join public.profiles p on p.cohort_id = s.cohort_id and p.role = 'learner'
  left join public.attendance a on a.session_id = s.id and a.learner_id = p.id
  where s.cohort_id = p_cohort
    and (s.starts_at at time zone public.app_tz())::date between p_start and p_end
    and (a.id is not null
         or (p.is_active
             and (p.joined_on is null or (s.starts_at at time zone public.app_tz())::date >= p.joined_on)
             and (p.exit_on   is null or (s.starts_at at time zone public.app_tz())::date <= p.exit_on)))
  order by p.full_name, s.starts_at;
$$;

-- ---------- 9g. Consent (POPIA) + beta feedback ----------
create function public.accept_consent() returns void language sql security definer set search_path = 'public' as $$
  update public.profiles set consented_at = coalesce(consented_at, now()) where id = (select auth.uid());
$$;

create table public.beta_feedback (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles(id) on delete cascade,
  page       text,
  message    text not null check (length(trim(message)) > 0),
  created_at timestamptz not null default now()
);
create index beta_feedback_author_idx on public.beta_feedback (author_id);
alter table public.beta_feedback enable row level security;
create policy feedback_insert on public.beta_feedback for insert to authenticated with check (author_id = (select auth.uid()));
create policy feedback_read on public.beta_feedback for select to authenticated
  using (author_id = (select auth.uid()) or (select public.is_admin()));
revoke all on public.beta_feedback from anon, authenticated;
grant select, insert on public.beta_feedback to authenticated;

-- ---------- 9h. Execute rights for every new function ----------
revoke execute on function public.set_session_window(uuid, boolean), public.submit_evidence(uuid, text),
  public.register_rows(uuid, date, date), public.accept_consent(), public.admin_update_profile(uuid, jsonb),
  public.mark_attendance(uuid, double precision, double precision), public.decide_leave(uuid, text, text)
  from public, anon;
grant execute on function public.set_session_window(uuid, boolean), public.submit_evidence(uuid, text),
  public.register_rows(uuid, date, date), public.accept_consent(), public.admin_update_profile(uuid, jsonb),
  public.mark_attendance(uuid, double precision, double precision), public.decide_leave(uuid, text, text)
  to authenticated;
revoke execute on function public.fill_session_attendance(uuid), public.open_due_sessions(),
  public.close_finished_sessions(), public.sessions_delete_lock() from public, anon, authenticated;
