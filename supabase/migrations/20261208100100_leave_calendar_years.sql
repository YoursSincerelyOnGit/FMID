-- Keep the stored day count for single-year decisions. Split cross-year requests
-- at 1 January using the same working-day calendar as the request form.
create function public.leave_days_in_year(p_start date, p_end date, p_days int, p_year int)
returns int language sql stable set search_path = 'public' as $$
  select case
    when p_end < make_date(p_year, 1, 1) or p_start >= make_date(p_year + 1, 1, 1) then 0
    when p_start >= make_date(p_year, 1, 1) and p_end < make_date(p_year + 1, 1, 1) then p_days
    else public.working_days_between(greatest(p_start, make_date(p_year, 1, 1)),
                                    least(p_end, make_date(p_year, 12, 31)))
  end;
$$;

create or replace function public.leave_used_days(p_learner uuid, p_type uuid, p_year int, p_statuses text[])
returns numeric language sql stable security definer set search_path = 'public' as $$
  select coalesce(sum(public.leave_days_in_year(starts_on, ends_on, working_days, p_year)), 0)
  from public.leave_requests
  where learner_id = p_learner and leave_type_id = p_type and status = any (p_statuses)
    and starts_on < make_date(p_year + 1, 1, 1) and ends_on >= make_date(p_year, 1, 1);
$$;

create function public.check_leave_entitlement(
  p_learner uuid, p_type public.leave_types, p_start date, p_end date, p_days int, p_statuses text[]
) returns void language plpgsql set search_path = 'public' as $$
declare v_year int; v_days int;
begin
  if not p_type.counts_against_balance or p_type.category <> 'ordinary' then return; end if;
  for v_year in extract(year from p_start)::int..extract(year from p_end)::int loop
    v_days := public.leave_days_in_year(p_start, p_end, p_days, v_year);
    if v_days > 0
       and public.leave_used_days(p_learner, p_type.id, v_year, p_statuses) + v_days > p_type.annual_days then
      raise exception 'Not enough % leave available in %', p_type.name, v_year using errcode = '22023';
    end if;
  end loop;
end $$;
revoke execute on function public.check_leave_entitlement(uuid, public.leave_types, date, date, int, text[])
  from public, anon, authenticated;

create or replace function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd int; v_row public.leave_requests;
begin
  if not public.is_learner() then raise exception 'Only learners can request leave' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_end < p_start then
    raise exception 'Choose a valid start and end date' using errcode = '22023';
  end if;
  v_wd := public.working_days_between(p_start, p_end);
  if v_wd < 1 then raise exception 'The selected dates contain no working days' using errcode = '22023'; end if;
  if v_t.requires_attachment and p_attachment_path is null then raise exception 'A supporting document is required for this leave type' using errcode = '22023'; end if;
  if p_attachment_path is not null and split_part(p_attachment_path, '/', 1) <> v_uid::text then
    raise exception 'Invalid attachment path' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = v_uid for update;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status in ('pending','approved')
             and r.starts_on <= p_end and r.ends_on >= p_start) then
    raise exception 'You already have leave covering some of these dates' using errcode = '22023';
  end if;
  perform public.check_leave_entitlement(v_uid, v_t, p_start, p_end, v_wd, array['approved','pending']);
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, reason, attachment_path)
  values (v_uid, p_type, p_start, p_end, v_wd, p_reason, p_attachment_path) returning * into v_row;
  return v_row;
end $$;

create or replace function public.decide_leave(p_id uuid, p_decision text, p_note text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_t public.leave_types; v_row public.leave_requests; v_cohort uuid;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into v_r from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_r.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  select cohort_id into v_cohort from public.profiles where id = v_r.learner_id for update;
  select * into v_t from public.leave_types where id = v_r.leave_type_id;
  if p_decision = 'approved' then
    perform public.check_leave_entitlement(v_r.learner_id, v_t, v_r.starts_on, v_r.ends_on, v_r.working_days, array['approved']);
  end if;
  update public.leave_requests set status = p_decision, decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_id returning * into v_row;
  if p_decision = 'approved' then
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

create or replace view public.leave_balances with (security_invoker = off) as
select p.id as learner_id, p.full_name, t.id as leave_type_id, t.name, t.code, t.category, t.annual_days,
       current_year.year,
       totals.taken_days, totals.pending_days,
       case when t.category = 'ordinary' and t.counts_against_balance
            then t.annual_days - totals.taken_days else t.annual_days end as remaining_days,
       t.category = 'ordinary' and t.counts_against_balance as counts_against_balance
from public.profiles p cross join public.leave_types t
cross join lateral (select extract(year from now() at time zone public.app_tz())::int as year) current_year
cross join lateral (
  select coalesce(sum(public.leave_days_in_year(r.starts_on, r.ends_on, r.working_days, current_year.year))
                  filter (where r.status = 'approved'), 0)::bigint as taken_days,
         coalesce(sum(public.leave_days_in_year(r.starts_on, r.ends_on, r.working_days, current_year.year))
                  filter (where r.status = 'pending'), 0)::bigint as pending_days
  from public.leave_requests r
  where r.learner_id = p.id and r.leave_type_id = t.id and r.status in ('approved', 'pending')
    and r.starts_on < make_date(current_year.year + 1, 1, 1) and r.ends_on >= make_date(current_year.year, 1, 1)
) totals
where p.role = 'learner' and t.is_active
  and (p.id = (select auth.uid()) or public.can_read_all());
