-- =====================================================
-- 8. DEDAT sign-off: manager locks a cohort + period. Nobody (admins included) can then
--    insert or edit attendance or sessions inside it. Only revoke_signoff() (admin) reopens it.
-- =====================================================

create table public.signoffs (
  id            uuid primary key default gen_random_uuid(),
  cohort_id     uuid not null references public.cohorts(id)  on delete restrict,
  period_start  date not null,
  period_end    date not null,
  signed_by     uuid not null references public.profiles(id) on delete restrict,
  signed_at     timestamptz not null default now(),
  note          text,
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles(id) on delete set null,
  revoke_reason text,
  check (period_end >= period_start)
);
create index signoffs_cohort_idx on public.signoffs (cohort_id, period_start, period_end);
alter table public.signoffs enable row level security;
create policy signoffs_read on public.signoffs for select to authenticated
  using ((select public.can_read_all()) or public.is_facilitator_of(cohort_id));
revoke all on public.signoffs from anon, authenticated;
grant select on public.signoffs to authenticated;    -- writes: RPCs only

create function public.is_period_signed(p_cohort uuid, p_date date)
returns boolean language sql stable security definer set search_path = 'public' as $$
  select exists (select 1 from public.signoffs so where so.cohort_id = p_cohort and so.revoked_at is null
                 and p_date between so.period_start and so.period_end);
$$;
revoke execute on function public.is_period_signed(uuid, date) from public, anon;
grant  execute on function public.is_period_signed(uuid, date) to authenticated;

create function public.attendance_signoff_lock() returns trigger language plpgsql security definer set search_path = 'public' as $$
declare v_cohort uuid; v_date date;
begin
  select cohort_id, (starts_at at time zone public.app_tz())::date into v_cohort, v_date from public.sessions where id = new.session_id;
  if public.is_period_signed(v_cohort, v_date) then
    raise exception 'This period has been signed off and is locked' using errcode = '42501'; end if;
  return new;
end $$;
create trigger attendance_signoff_lock before insert or update on public.attendance
  for each row execute function public.attendance_signoff_lock();

create function public.sessions_signoff_lock() returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  if public.is_period_signed(new.cohort_id, (new.starts_at at time zone public.app_tz())::date)
     or (tg_op = 'UPDATE' and public.is_period_signed(old.cohort_id, (old.starts_at at time zone public.app_tz())::date)) then
    raise exception 'This period has been signed off and is locked' using errcode = '42501'; end if;
  return new;
end $$;
create trigger sessions_signoff_lock before insert or update on public.sessions
  for each row execute function public.sessions_signoff_lock();

create function public.sign_off_period(p_cohort uuid, p_start date, p_end date, p_note text default null)
returns public.signoffs language plpgsql security definer set search_path = 'public' as $$
declare v_open int; v_unverified int; v_row public.signoffs; r record;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  if exists (select 1 from public.signoffs where cohort_id = p_cohort and revoked_at is null
             and period_start <= p_end and period_end >= p_start) then
    raise exception 'Part of this period is already signed off' using errcode = '22023'; end if;

  select count(*) into v_open from public.sessions s
   where s.cohort_id = p_cohort and now() < s.ends_at + interval '5 minutes'
     and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;
  if v_open > 0 then raise exception '% session(s) in this period have not finished', v_open using errcode = '22023'; end if;

  for r in select id from public.sessions s where s.cohort_id = p_cohort
           and (s.starts_at at time zone public.app_tz())::date between p_start and p_end loop
    perform public.fill_session_attendance(r.id);
  end loop;

  select count(*) into v_unverified from public.attendance a join public.sessions s on s.id = a.session_id
   where s.cohort_id = p_cohort and a.facilitator_verified_at is null
     and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;
  if v_unverified > 0 then
    raise exception '% attendance record(s) are not verified by a facilitator yet', v_unverified using errcode = '22023'; end if;

  update public.attendance a set locked_at = now()
   from public.sessions s where s.id = a.session_id and s.cohort_id = p_cohort
    and (s.starts_at at time zone public.app_tz())::date between p_start and p_end;   -- lock rows first...
  insert into public.signoffs (cohort_id, period_start, period_end, signed_by, note)  -- ...then record the sign-off
  values (p_cohort, p_start, p_end, (select auth.uid()), p_note) returning * into v_row;
  return v_row;
end $$;

create function public.revoke_signoff(p_id uuid, p_reason text)
returns public.signoffs language plpgsql security definer set search_path = 'public' as $$
declare v_row public.signoffs;
begin
  if not public.is_admin() then raise exception 'Only admins can reopen a signed-off period' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) < 10 then raise exception 'A reason of at least 10 characters is required' using errcode = '22023'; end if;
  update public.signoffs set revoked_at = now(), revoked_by = (select auth.uid()), revoke_reason = p_reason
   where id = p_id and revoked_at is null returning * into v_row;
  if not found then raise exception 'Sign-off not found or already revoked' using errcode = 'P0002'; end if;
  perform set_config('app.unlocking', 'on', true);
  update public.attendance a set locked_at = null from public.sessions s
   where s.id = a.session_id and s.cohort_id = v_row.cohort_id and a.locked_at is not null
     and (s.starts_at at time zone public.app_tz())::date between v_row.period_start and v_row.period_end;
  perform set_config('app.unlocking', 'off', true);
  return v_row;
end $$;
revoke execute on function public.sign_off_period(uuid, date, date, text), public.revoke_signoff(uuid, text) from public, anon;
grant  execute on function public.sign_off_period(uuid, date, date, text), public.revoke_signoff(uuid, text) to authenticated;
