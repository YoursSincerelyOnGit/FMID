-- A verified attendance record and a signed roster are two distinct events.
create table public.session_signoffs (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  signed_by uuid not null references public.profiles(id) on delete restrict,
  signed_at timestamptz not null default now()
);
alter table public.session_signoffs enable row level security;
create policy session_signoffs_read on public.session_signoffs for select to authenticated
  using (((select public.can_read_all()) or (select public.is_facilitator()))
    and exists (select 1 from public.sessions s where s.id = session_signoffs.session_id));
revoke all on public.session_signoffs from public, anon, authenticated;
grant select on public.session_signoffs to authenticated;

-- A correction invalidates the active roster sign-off. Locking and reopening a manager
-- period change only locked_at, so they preserve the facilitator signature.
create function public.invalidate_session_signoff() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  if tg_table_name = 'sessions' then
    if (new.cohort_id, new.location_id, new.facilitator_id, new.title, new.activity_type,
        new.verification_method, new.starts_at, new.ends_at, new.late_after_minutes)
      is distinct from
       (old.cohort_id, old.location_id, old.facilitator_id, old.title, old.activity_type,
        old.verification_method, old.starts_at, old.ends_at, old.late_after_minutes) then
      delete from public.session_signoffs where session_id = new.id;
    end if;
  elsif tg_op = 'INSERT' then
    delete from public.session_signoffs where session_id = new.session_id;
  elsif tg_op = 'DELETE' then
    delete from public.session_signoffs where session_id = old.session_id;
  elsif (to_jsonb(new) - 'locked_at') is distinct from (to_jsonb(old) - 'locked_at') then
    delete from public.session_signoffs where session_id in (old.session_id, new.session_id);
  end if;
  return null;
end $$;
revoke execute on function public.invalidate_session_signoff() from public, anon, authenticated;
create trigger invalidate_attendance_signoff after insert or update or delete on public.attendance
  for each row execute function public.invalidate_session_signoff();
create trigger invalidate_session_signoff after update on public.sessions
  for each row execute function public.invalidate_session_signoff();

-- Keep check-in, corrections and schedule changes from racing the short sign-off transaction.
-- NOWAIT lets callers retry immediately if a writer is already active.
create function public.lock_register_for_signoff() returns void
language plpgsql set search_path = 'public' as $$
begin
  lock table public.sessions, public.attendance in share row exclusive mode nowait;
exception when lock_not_available then
  raise exception 'Attendance is being updated. Try signing off again in a moment.' using errcode = '22023';
end $$;
revoke execute on function public.lock_register_for_signoff() from public, anon, authenticated;

create function public.sign_off_session(p_session_id uuid) returns public.session_signoffs
language plpgsql security definer set search_path = 'public' as $$
declare v_session public.sessions; v_row public.session_signoffs;
begin
  if not (public.is_facilitator() or public.is_admin()) then
    raise exception 'Only facilitators or administrators can sign off a roster' using errcode = '42501';
  end if;
  perform public.lock_register_for_signoff();
  select * into v_session from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or v_session.facilitator_id = (select auth.uid())
          or public.is_facilitator_of(v_session.cohort_id)) then
    raise exception 'This session is outside your assigned cohorts' using errcode = '42501';
  end if;
  if v_session.ends_at > now() then
    raise exception 'Wait for the session to finish before signing off' using errcode = '22023';
  end if;
  if public.is_period_signed(v_session.cohort_id, (v_session.starts_at at time zone public.app_tz())::date) then
    raise exception 'This period has been signed off and is locked' using errcode = '42501';
  end if;
  if exists (select 1 from public.attendance where session_id = p_session_id and facilitator_verified_at is null) then
    raise exception 'Review the pending attendance claims before signing off' using errcode = '22023';
  end if;
  perform public.fill_session_attendance(p_session_id);
  insert into public.session_signoffs (session_id, signed_by) values (p_session_id, (select auth.uid()))
  on conflict (session_id) do nothing returning * into v_row;
  if not found then select * into v_row from public.session_signoffs where session_id = p_session_id; end if;
  return v_row;
end $$;
revoke execute on function public.sign_off_session(uuid) from public, anon;
grant execute on function public.sign_off_session(uuid) to authenticated;

create or replace function public.sign_off_period(p_cohort uuid, p_start date, p_end date, p_note text default null)
returns public.signoffs language plpgsql security definer set search_path = 'public' as $$
declare v_ids uuid[]; v_row public.signoffs;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Choose a valid start and end date' using errcode = '22023';
  end if;
  if p_end > (now() at time zone public.app_tz())::date then
    raise exception 'You can only sign off days up to today' using errcode = '22023';
  end if;
  perform public.lock_register_for_signoff();
  if exists (select 1 from public.signoffs where cohort_id = p_cohort and revoked_at is null
             and period_start <= p_end and period_end >= p_start) then
    raise exception 'Part of this period is already signed off' using errcode = '22023';
  end if;
  select array_agg(id) into v_ids from public.sessions where cohort_id = p_cohort
    and starts_at >= (p_start::timestamp at time zone public.app_tz())
    and starts_at < ((p_end + 1)::timestamp at time zone public.app_tz());
  if v_ids is null then raise exception 'There are no sessions in this period' using errcode = '22023'; end if;
  if exists (select 1 from public.sessions where id = any(v_ids) and ends_at > now()) then
    raise exception 'Some sessions in this period are still running or scheduled' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) as candidate(id)
             where not exists (select 1 from public.session_signoffs ss where ss.session_id = candidate.id)) then
    raise exception 'Every session needs a facilitator sign-off first' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_signoffs ss where ss.session_id = any(v_ids) and ss.signed_by = (select auth.uid())) then
    raise exception 'Another manager or administrator must sign this period because you signed one of its rosters'
      using errcode = '22023';
  end if;
  update public.attendance set locked_at = now() where session_id = any(v_ids);
  insert into public.signoffs (cohort_id, period_start, period_end, signed_by, note)
  values (p_cohort, p_start, p_end, (select auth.uid()), nullif(trim(p_note), '')) returning * into v_row;
  return v_row;
end $$;

-- Keep recorded attendance in its original cohort after a learner transfers. A locked
-- roster contains only its recorded rows and stays stable as new learners join.
create or replace function public.register_rows(p_cohort uuid, p_start date, p_end date)
returns table (learner_id uuid, full_name text, session_id uuid, session_date date, starts_at timestamptz,
               title text, activity_type text, status text, verification_method_used text,
               verified boolean, locked boolean)
language sql stable security invoker set search_path = 'public' as $$
  select p.id, p.full_name, s.id, day.local_date, s.starts_at, s.title, s.activity_type,
         a.status, a.verification_method_used, a.facilitator_verified_at is not null, a.locked_at is not null
  from public.sessions s
  cross join lateral (select (s.starts_at at time zone public.app_tz())::date as local_date) day
  cross join lateral (
    select recorded.learner_id from public.attendance recorded where recorded.session_id = s.id
    union
    select eligible.id from public.profiles eligible
    where eligible.role = 'learner' and eligible.is_active and eligible.cohort_id = s.cohort_id
      and day.local_date between coalesce(eligible.joined_on, '-infinity') and coalesce(eligible.exit_on, 'infinity')
      and not public.is_period_signed(s.cohort_id, day.local_date)
      and not exists (select 1 from public.session_signoffs ss where ss.session_id = s.id)
  ) roster
  join public.profiles p on p.id = roster.learner_id
  left join public.attendance a on a.session_id = s.id and a.learner_id = p.id
  where s.cohort_id = p_cohort
    and s.starts_at >= (p_start::timestamp at time zone public.app_tz())
    and s.starts_at < ((p_end + 1)::timestamp at time zone public.app_tz())
  order by p.full_name, s.starts_at, s.id, p.id;
$$;

-- One database snapshot ties the exported attendance to the signatures. Aggregation
-- returns one result, even when a month's register exceeds the API's row limit.
create function public.register_snapshot(p_cohort uuid, p_start date, p_end date)
returns jsonb language sql stable security invoker set search_path = 'public' as $$
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(r order by r.starts_at, r.session_id, r.learner_id)
      from public.register_rows(p_cohort, p_start, p_end) r
    ), '[]'::jsonb),
    'leave', coalesce((
      select jsonb_agg(l order by l.starts_on, l.id) from public.leave_register l
      where l.cohort_id = p_cohort and l.starts_on <= p_end and l.ends_on >= p_start
    ), '[]'::jsonb),
    'signoffs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', so.id, 'period_start', so.period_start, 'period_end', so.period_end,
        'signed_at', so.signed_at, 'revoked_at', so.revoked_at, 'revoke_reason', so.revoke_reason,
        'profiles', jsonb_build_object('full_name', signer.full_name)
      ) order by so.signed_at desc, so.id)
      from public.signoffs so left join public.profiles signer on signer.id = so.signed_by
      where so.cohort_id = p_cohort
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'title', s.title, 'activity_type', s.activity_type,
        'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'session_signoffs', case when ss.session_id is not null then jsonb_build_object(
          'signed_at', ss.signed_at, 'profiles', jsonb_build_object('full_name', signer.full_name)
        ) end
      ) order by s.starts_at, s.id)
      from public.sessions s
      left join public.session_signoffs ss on ss.session_id = s.id
      left join public.profiles signer on signer.id = ss.signed_by
      where s.cohort_id = p_cohort
        and s.starts_at >= (p_start::timestamp at time zone public.app_tz())
        and s.starts_at < ((p_end + 1)::timestamp at time zone public.app_tz())
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.register_snapshot(uuid, date, date) from public, anon;
grant execute on function public.register_snapshot(uuid, date, date) to authenticated;
