-- =====================================================
-- Absent without a valid reason = 1 automatic unpaid leave day, taken off Annual Leave.
--
-- A day counts when the learner was marked 'absent', did not attend any other session that day, and no approved leave
-- covers it (approved leave of any type is a valid reason, including Unpaid Leave a manager recorded).
-- Each such day comes off the leave type Unpaid Leave is linked to (only_after_type_id = Annual Leave).
-- That balance never shows below 0: days it cannot cover are "owed" (unpaid_owed_days) and come off each new day earned
-- until nothing is owed.
-- Nothing is stored: it is calculated from attendance every time, so if the absence is explained later (leave approved,
-- mark corrected to present) the unpaid day disappears and the annual leave day comes back.
-- Mirrored in apps/web/local-backend (engine.ts unexplainedAbsentDays / leaveDeductedDays, rpc.ts request_leave / decide_leave).
-- =====================================================

-- ---------- helpers ----------
create or replace function public.leave_unexplained_absent_days(p_learner uuid, p_year int default null,
                                                               p_except_from date default null, p_except_to date default null)
returns int language sql stable security definer set search_path = 'public' as $$
  with d as (
    select distinct (s.starts_at at time zone public.app_tz())::date as day, a.status
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.learner_id = p_learner
  )
  select count(distinct d.day)::int from d
  where d.status = 'absent'
    and (p_year is null or extract(year from d.day) = p_year)
    and (p_except_from is null or d.day not between p_except_from and p_except_to)
    and not exists (select 1 from d d2 where d2.day = d.day and d2.status in ('present','late'))
    and not exists (select 1 from public.leave_requests r
                     where r.learner_id = p_learner and r.status = 'approved' and d.day between r.starts_on and r.ends_on);
$$;
revoke execute on function public.leave_unexplained_absent_days(uuid, int, date, date) from public, anon, authenticated;

-- Unexplained absent days charged to a leave type: only the type an active Unpaid Leave is linked to (Annual Leave);
-- all time for built-up types, the calendar year for fixed types. p_except_*: leave about to be booked/approved for those
-- dates explains the absences in it, so they are not counted twice.
-- The balances view calls this, so authenticated may execute it, but only for themself (or staff who can read all).
create or replace function public.leave_deducted_days(p_learner uuid, p_type uuid, p_year int,
                                                     p_except_from date default null, p_except_to date default null)
returns int language sql stable security definer set search_path = 'public' as $$
  select case
    when not (p_learner = (select auth.uid()) or public.can_read_all()) then 0
    when not exists (select 1 from public.leave_types u
                      where u.is_active and u.manager_only and u.attendance_status = 'absent' and u.only_after_type_id = p_type) then 0
    else public.leave_unexplained_absent_days(p_learner,
           case when (select accrual_days_worked from public.leave_types where id = p_type) is null then p_year end,
           p_except_from, p_except_to)
  end;
$$;
revoke execute on function public.leave_deducted_days(uuid, uuid, int, date, date) from public, anon;
grant  execute on function public.leave_deducted_days(uuid, uuid, int, date, date) to authenticated;

-- days a learner can still book: earned - approved - pending - unexplained absences; 0 once built-up leave has expired
create or replace function public.leave_available_days(p_learner uuid, p_type uuid, p_year int)
returns numeric language sql stable security definer set search_path = 'public' as $$
  select case when t.accrual_days_worked is not null and public.leave_expires_on(p_learner) is not null
                   and (now() at time zone public.app_tz())::date > public.leave_expires_on(p_learner) then 0
              else public.leave_entitled_days(p_learner, p_type)
                   - public.leave_used_days(p_learner, p_type, p_year, array['approved','pending'])
                   - public.leave_deducted_days(p_learner, p_type, p_year) end
  from public.leave_types t where t.id = p_type;
$$;

-- ---------- request: as 20261124110000, unexplained absences count against the balance ----------
create or replace function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd int; v_row public.leave_requests; v_expires date; v_year int;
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
    v_year := extract(year from p_start)::int;
    if public.leave_used_days(v_uid, p_type, v_year, array['approved','pending'])
       + public.leave_deducted_days(v_uid, p_type, v_year, p_start, p_end) + v_wd
       > public.leave_entitled_days(v_uid, p_type) then
      raise exception 'Not enough % left for this request', v_t.name using errcode = '22023'; end if;
  end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, reason, attachment_path)
  values (v_uid, p_type, p_start, p_end, v_wd, p_reason, p_attachment_path) returning * into v_row;
  return v_row;
end $$;

-- ---------- decide: as 20261124110000, unexplained absences count against the balance ----------
create or replace function public.decide_leave(p_id uuid, p_decision text, p_note text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_t public.leave_types; v_row public.leave_requests; v_year int;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into v_r from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_r.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  select * into v_t from public.leave_types where id = v_r.leave_type_id;
  v_year := extract(year from v_r.starts_on)::int;
  if p_decision = 'approved' and v_t.counts_against_balance and v_t.category = 'ordinary'
     and public.leave_used_days(v_r.learner_id, v_r.leave_type_id, v_year, array['approved'])
         + public.leave_deducted_days(v_r.learner_id, v_r.leave_type_id, v_year, v_r.starts_on, v_r.ends_on)
         + v_r.working_days > public.leave_entitled_days(v_r.learner_id, v_r.leave_type_id) then
    raise exception 'Approving this would exceed the learner''s balance' using errcode = '22023'; end if;
  update public.leave_requests set status = p_decision, decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_id returning * into v_row;
  if p_decision = 'approved' then perform public.apply_leave_to_attendance(v_row.id); end if;
  return v_row;
end $$;

-- ---------- balances: absent_days and unpaid_owed_days; remaining never below 0 ----------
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

revoke all on public.leave_balances from anon, authenticated;
grant select on public.leave_balances to authenticated;
