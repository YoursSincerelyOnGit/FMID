-- =====================================================
-- 7. Automation: open / close sessions, mark absentees, facilitator verification
-- =====================================================

-- [supabase-only] enable pg_cron (also available under Database > Extensions)
create extension if not exists pg_cron;

-- Fill in every learner who has no record: on_leave if approved leave covers the day, else absent
create function public.fill_session_attendance(p_session_id uuid)
returns int language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_n int;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then return 0; end if;
  insert into public.attendance (session_id, learner_id, status, source, verification_method_used)
  select v_s.id, p.id,
         case when exists (select 1 from public.leave_requests r
                           where r.learner_id = p.id and r.status = 'approved'
                             and (v_s.starts_at at time zone public.app_tz())::date between r.starts_on and r.ends_on)
              then 'on_leave' else 'absent' end,
         'system', 'system'
  from public.profiles p
  where p.cohort_id = v_s.cohort_id and p.role = 'learner' and p.is_active
  on conflict (session_id, learner_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- every 2 min: open check-in 5 min before start
create function public.open_due_sessions() returns void language sql security definer set search_path = 'public' as $$
  update public.sessions set is_active = true
  where not is_active and starts_at - interval '5 minutes' <= now() and ends_at > now();
$$;

-- every 2 min: 5 min after end => mark un-checked-in learners and close
create function public.close_finished_sessions() returns void language plpgsql security definer set search_path = 'public' as $$
declare r record;
begin
  for r in select id from public.sessions where is_active and ends_at + interval '5 minutes' < now() loop
    begin
      perform public.fill_session_attendance(r.id);
      update public.sessions set is_active = false where id = r.id;
    exception when others then
      raise warning 'close_finished_sessions: session % skipped: %', r.id, sqlerrm;   -- one bad session never blocks the rest
    end;
  end loop;
end $$;
revoke execute on function public.fill_session_attendance(uuid), public.open_due_sessions(),
  public.close_finished_sessions() from public, anon, authenticated;

do $$ begin perform cron.unschedule('open-due-sessions');      exception when others then null; end $$;
do $$ begin perform cron.unschedule('close-finished-sessions'); exception when others then null; end $$;
select cron.schedule('open-due-sessions',      '*/2 * * * *', $$select public.open_due_sessions()$$);
select cron.schedule('close-finished-sessions', '*/2 * * * *', $$select public.close_finished_sessions()$$);

-- facilitator sign-off for ONE session (the first of the two sign-off levels)
create function public.verify_session(p_session_id uuid)
returns int language plpgsql security definer set search_path = 'public' as $$
declare v_s public.sessions; v_n int;
begin
  select * into v_s from public.sessions where id = p_session_id;
  if not found then raise exception 'Session not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or (public.is_facilitator() and (v_s.facilitator_id = (select auth.uid()) or public.is_facilitator_of(v_s.cohort_id)))) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  if now() < v_s.ends_at then raise exception 'The session has not ended yet' using errcode = '22023'; end if;
  perform public.fill_session_attendance(p_session_id);
  update public.attendance set facilitator_verified_by = (select auth.uid()), facilitator_verified_at = now()
   where session_id = p_session_id and facilitator_verified_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.verify_session(uuid) from public, anon;
grant  execute on function public.verify_session(uuid) to authenticated;
