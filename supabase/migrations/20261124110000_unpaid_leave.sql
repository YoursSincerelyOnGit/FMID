-- =====================================================
-- Unpaid Leave: a manager-only leave type, linked to Annual Leave and to 'absent' in attendance.
--   * manager_only: learners cannot request it; a manager (or admin) records it with record_leave(). It is approved at once.
--   * attendance_status = 'absent': the days stay Absent in attendance/the register (normal leave shows 'on_leave').
--     Absent days are not days worked, so they do not build up leave.
--   * only_after_type_id = Annual Leave: it can only be recorded once the learner has no Annual Leave left
--     (earned - taken - pending, or expired).
-- These three columns are set up here only. Leave Settings shows the type but cannot change it (trigger below).
-- Mirrored in apps/web/local-backend (engine.ts isManagerOnly / leaveAvailableDays, rpc.ts record_leave).
-- =====================================================

alter table public.leave_types
  add column if not exists manager_only boolean not null default false,
  add column if not exists attendance_status text not null default 'on_leave' check (attendance_status in ('on_leave','absent')),
  add column if not exists only_after_type_id uuid references public.leave_types(id) on delete set null;

insert into public.leave_types (name, code, category, annual_days, counts_against_balance, requires_attachment,
                                manager_only, attendance_status, only_after_type_id)
select 'Unpaid Leave', 'UL', 'ordinary', 0, false, false, true, 'absent',
       (select id from public.leave_types where code = 'AL' order by name limit 1)
where not exists (select 1 from public.leave_types where name = 'Unpaid Leave');

-- Manager-only types cannot be created or changed from the app (only by migrations, where auth.uid() is null).
create or replace function public.leave_types_protect()
returns trigger language plpgsql set search_path = 'public' as $$
begin
  if (select auth.uid()) is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    if new.manager_only or new.attendance_status <> 'on_leave' or new.only_after_type_id is not null then
      raise exception 'Manager-only leave types are set up by the system' using errcode = '42501'; end if;
    return new;
  end if;
  if old.manager_only then raise exception 'Manager-only leave types are set up by the system' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' and (new.manager_only or new.attendance_status <> 'on_leave' or new.only_after_type_id is not null) then
    raise exception 'Manager-only leave types are set up by the system' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists leave_types_protect on public.leave_types;
create trigger leave_types_protect before insert or update or delete on public.leave_types
  for each row execute function public.leave_types_protect();

-- ---------- helpers ----------
-- days a learner can still book: earned - approved - pending; 0 once built-up leave has expired
create or replace function public.leave_available_days(p_learner uuid, p_type uuid, p_year int)
returns numeric language sql stable security definer set search_path = 'public' as $$
  select case when t.accrual_days_worked is not null and public.leave_expires_on(p_learner) is not null
                   and (now() at time zone public.app_tz())::date > public.leave_expires_on(p_learner) then 0
              else public.leave_entitled_days(p_learner, p_type)
                   - public.leave_used_days(p_learner, p_type, p_year, array['approved','pending']) end
  from public.leave_types t where t.id = p_type;
$$;
revoke execute on function public.leave_available_days(uuid, uuid, int) from public, anon, authenticated;

-- ---------- attendance: unpaid leave days stay 'absent' ----------
create or replace function public.fill_session_attendance(p_session_id uuid)
returns int language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_n int; v_day date;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then return 0; end if;
  v_day := (v_s.starts_at at time zone public.app_tz())::date;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used)
  select v_s.id, p.id,
         coalesce((select t.attendance_status
                     from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
                    where r.learner_id = p.id and r.status = 'approved'
                      and v_day between r.starts_on and r.ends_on
                    limit 1), 'absent'),
         'system', 'system'
  from public.profiles p
  where p.cohort_id = v_s.cohort_id and p.role = 'learner' and p.is_active
    and (p.joined_on is null or v_day >= p.joined_on)
    and (p.exit_on   is null or v_day <= p.exit_on)
  on conflict (session_id, learner_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 'absent' rows already recorded in the leave window become 'on_leave' (normal leave only; never signed-off periods)
create or replace function public.apply_leave_to_attendance(p_request uuid)
returns void language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_cohort uuid;
begin
  select * into v_r from public.leave_requests where id = p_request;
  if not found then return; end if;
  if (select attendance_status from public.leave_types where id = v_r.leave_type_id) <> 'on_leave' then return; end if;
  select cohort_id into v_cohort from public.profiles where id = v_r.learner_id;
  update public.attendance a
     set status = 'on_leave', source = 'system', verification_method_used = 'system', note = 'Approved leave',
         facilitator_verified_by = null, facilitator_verified_at = null
    from public.sessions s
   where s.id = a.session_id and a.learner_id = v_r.learner_id and a.status = 'absent' and a.locked_at is null
     and s.cohort_id = v_cohort
     and (s.starts_at at time zone public.app_tz())::date between v_r.starts_on and v_r.ends_on
     and not public.is_period_signed(s.cohort_id, (s.starts_at at time zone public.app_tz())::date);
end $$;
revoke execute on function public.apply_leave_to_attendance(uuid) from public, anon, authenticated;

-- ---------- request: learners cannot request manager-only types (otherwise as 20261124100000) ----------
create or replace function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd int; v_row public.leave_requests; v_expires date;
begin
  if not public.is_learner() then raise exception 'Only learners can request leave' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
  if v_t.manager_only then raise exception 'Only a manager can record %', v_t.name using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  v_wd := public.working_days_between(p_start, p_end);
  if v_wd < 1 then raise exception 'The selected dates contain no working days' using errcode = '22023'; end if;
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
    if public.leave_used_days(v_uid, p_type, extract(year from p_start)::int, array['approved','pending']) + v_wd
       > public.leave_entitled_days(v_uid, p_type) then
      raise exception 'Not enough % left for this request', v_t.name using errcode = '22023'; end if;
  end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, reason, attachment_path)
  values (v_uid, p_type, p_start, p_end, v_wd, p_reason, p_attachment_path) returning * into v_row;
  return v_row;
end $$;

-- ---------- decide: as 20261124100000; only normal leave turns 'absent' into 'on_leave' ----------
create or replace function public.decide_leave(p_id uuid, p_decision text, p_note text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_t public.leave_types; v_row public.leave_requests;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into v_r from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_r.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  select * into v_t from public.leave_types where id = v_r.leave_type_id;
  if p_decision = 'approved' and v_t.counts_against_balance and v_t.category = 'ordinary'
     and public.leave_used_days(v_r.learner_id, v_r.leave_type_id, extract(year from v_r.starts_on)::int, array['approved']) + v_r.working_days
         > public.leave_entitled_days(v_r.learner_id, v_r.leave_type_id) then
    raise exception 'Approving this would exceed the learner''s balance' using errcode = '22023'; end if;
  update public.leave_requests set status = p_decision, decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_id returning * into v_row;
  if p_decision = 'approved' then perform public.apply_leave_to_attendance(v_row.id); end if;
  return v_row;
end $$;

-- ---------- record: a manager records a manager-only type (Unpaid Leave) for a learner ----------
create or replace function public.record_leave(p_learner uuid, p_type uuid, p_start date, p_end date, p_reason text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_t public.leave_types; v_after public.leave_types; v_name text; v_wd int; v_left numeric; v_row public.leave_requests;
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
  if exists (select 1 from public.leave_requests r where r.learner_id = p_learner and r.status in ('pending','approved')
             and r.starts_on <= p_end and r.ends_on >= p_start) then
    raise exception 'The learner already has leave covering some of these dates' using errcode = '22023'; end if;
  if v_t.only_after_type_id is not null then
    select * into v_after from public.leave_types where id = v_t.only_after_type_id and is_active;
    if found then
      v_left := public.leave_available_days(p_learner, v_after.id, extract(year from p_start)::int);
      if v_left >= 1 then
        raise exception '% still has % day(s) of %. % can only be recorded once it is used up.',
          coalesce(v_name, 'The learner'), v_left, v_after.name, v_t.name using errcode = '22023'; end if;
    end if;
  end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, reason, status, decided_by, decided_at)
  values (p_learner, p_type, p_start, p_end, v_wd, p_reason, 'approved', (select auth.uid()), now()) returning * into v_row;
  perform public.apply_leave_to_attendance(v_row.id);   -- does nothing for unpaid leave: its days stay 'absent'
  return v_row;
end $$;
revoke execute on function public.record_leave(uuid, uuid, date, date, text) from public, anon;
grant  execute on function public.record_leave(uuid, uuid, date, date, text) to authenticated;

-- ---------- balances: manager-only types have no balance (otherwise as 20261124100000) ----------
drop view public.leave_balances;
create view public.leave_balances with (security_invoker = off) as
with l as (
  select p.id, p.full_name, (now() at time zone public.app_tz())::date as today,
         (select count(distinct (s.starts_at at time zone public.app_tz())::date)::int
            from public.attendance a join public.sessions s on s.id = a.session_id
           where a.learner_id = p.id and a.status in ('present','late') and a.facilitator_verified_at is not null) as worked,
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
       case when x.expired then 0 else e.entitled - u.taken end as remaining_days,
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
cross join lateral (select coalesce(t.accrual_days_worked is not null and l.expires_on is not null and l.today > l.expires_on, false) as expired) x
where t.is_active and not t.manager_only;

revoke all on public.leave_balances from anon, authenticated;
grant select on public.leave_balances to authenticated;
