-- =====================================================
-- Leave that builds up from days worked, and expires 6 months after the cohort ends.
--
-- A cohort can start at any time of the year, so a calendar-year allowance does not fit. Each leave type is now one of:
--   * Built up (leave_types.accrual_days_worked = N): 1 day of leave for every N days worked. No yearly reset.
--     Whatever is left expires 6 months after the learner's cohort ends (cohorts.ends_on + 6 months).
--   * Fixed (accrual_days_worked is null): annual_days every calendar year, as before.
-- A "day worked" is a date on which the learner has a verified 'present' or 'late' mark.
-- Mirrored in apps/web/local-backend (engine.ts leave helpers, rpc.ts request_leave / decide_leave).
-- =====================================================

alter table public.leave_types add column if not exists accrual_days_worked numeric(5,1)
  check (accrual_days_worked is null or accrual_days_worked > 0);
comment on column public.leave_types.accrual_days_worked is
  '1 day of leave per this many days worked (null = fixed annual_days per calendar year)';

-- BCEA-style defaults: annual leave 1 day per 17 days worked, sick leave 1 day per 26. Family responsibility stays fixed.
update public.leave_types set accrual_days_worked = 17 where code = 'AL' and accrual_days_worked is null;
update public.leave_types set accrual_days_worked = 26 where code = 'SL' and accrual_days_worked is null;

-- ---------- helpers ----------
create or replace function public.leave_days_worked(p_learner uuid)
returns int language sql stable security definer set search_path = 'public' as $$
  select case when p_learner = (select auth.uid()) or public.can_read_all() then (
    select count(distinct (s.starts_at at time zone public.app_tz())::date)::int
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.learner_id = p_learner and a.status in ('present','late') and a.facilitator_verified_at is not null
  ) end;
$$;

create or replace function public.leave_expires_on(p_learner uuid)
returns date language sql stable security definer set search_path = 'public' as $$
  select (c.ends_on + interval '6 months')::date
  from public.profiles p join public.cohorts c on c.id = p.cohort_id
  where p.id = p_learner;
$$;

-- days earned so far (built-up types) or the yearly allowance (fixed types). Called from the RPCs only.
create or replace function public.leave_entitled_days(p_learner uuid, p_type uuid)
returns numeric language sql stable security definer set search_path = 'public' as $$
  select case when t.accrual_days_worked is null then t.annual_days
              else floor((
                select count(distinct (s.starts_at at time zone public.app_tz())::date)
                from public.attendance a join public.sessions s on s.id = a.session_id
                where a.learner_id = p_learner and a.status in ('present','late') and a.facilitator_verified_at is not null
              ) / t.accrual_days_worked) end
  from public.leave_types t where t.id = p_type;
$$;

-- days used: all time for built-up types, the calendar year p_year for fixed types (same signature as before)
create or replace function public.leave_used_days(p_learner uuid, p_type uuid, p_year int, p_statuses text[])
returns numeric language sql stable security definer set search_path = 'public' as $$
  select coalesce(sum(r.working_days), 0)
  from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
  where r.learner_id = p_learner and r.leave_type_id = p_type and r.status = any (p_statuses)
    and (t.accrual_days_worked is not null or extract(year from r.starts_on) = p_year);
$$;

revoke execute on function public.leave_entitled_days(uuid, uuid), public.leave_used_days(uuid, uuid, int, text[])
  from public, anon, authenticated;
revoke execute on function public.leave_days_worked(uuid), public.leave_expires_on(uuid) from public, anon;
grant  execute on function public.leave_days_worked(uuid), public.leave_expires_on(uuid) to authenticated;

-- ---------- request: earned balance, and built-up leave must be taken before it expires ----------
create or replace function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd int; v_row public.leave_requests; v_expires date;
begin
  if not public.is_learner() then raise exception 'Only learners can request leave' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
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

-- ---------- decide: same as 20261116100000, balance check uses the earned days ----------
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
     and public.leave_used_days(v_r.learner_id, v_r.leave_type_id, extract(year from v_r.starts_on)::int, array['approved']) + v_r.working_days
         > public.leave_entitled_days(v_r.learner_id, v_r.leave_type_id) then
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

-- ---------- balances view: earned, taken, pending, remaining, expiry ----------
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
where t.is_active;

revoke all on public.leave_balances from anon, authenticated;
grant select on public.leave_balances to authenticated;
