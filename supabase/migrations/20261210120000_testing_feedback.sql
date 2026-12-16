-- Published national holidays for the programme's 2026/2027 calendar.
-- https://www.gov.za/about-sa/public-holidays
-- https://www.gov.za/news/media-statements/president-cyril-ramaphosa-declares-election-day
insert into public.public_holidays (holiday_on, name) values
  ('2026-01-01', 'New Year''s Day'), ('2026-03-21', 'Human Rights Day'),
  ('2026-04-03', 'Good Friday'), ('2026-04-06', 'Family Day'), ('2026-04-27', 'Freedom Day'),
  ('2026-05-01', 'Workers'' Day'), ('2026-06-16', 'Youth Day'), ('2026-08-09', 'National Women''s Day'),
  ('2026-08-10', 'National Women''s Day observed'), ('2026-09-24', 'Heritage Day'),
  ('2026-11-04', 'Local Government Election Day'), ('2026-12-16', 'Day of Reconciliation'),
  ('2026-12-25', 'Christmas Day'), ('2026-12-26', 'Day of Goodwill'),
  ('2027-01-01', 'New Year''s Day'), ('2027-03-21', 'Human Rights Day'),
  ('2027-03-22', 'Human Rights Day observed'), ('2027-03-26', 'Good Friday'), ('2027-03-29', 'Family Day'),
  ('2027-04-27', 'Freedom Day'), ('2027-05-01', 'Workers'' Day'), ('2027-06-16', 'Youth Day'),
  ('2027-08-09', 'National Women''s Day'), ('2027-09-24', 'Heritage Day'),
  ('2027-12-16', 'Day of Reconciliation'), ('2027-12-25', 'Christmas Day'),
  ('2027-12-26', 'Day of Goodwill'), ('2027-12-27', 'Day of Goodwill observed')
on conflict (holiday_on) do nothing;

create table public.cohort_announcements (
  cohort_id uuid primary key references public.cohorts(id) on delete cascade,
  message text not null check (length(trim(message)) between 1 and 1000),
  published_at timestamptz not null default now()
);

alter table public.cohort_announcements enable row level security;
revoke all on public.cohort_announcements from anon, authenticated;
grant select, insert, update, delete on public.cohort_announcements to authenticated;

create policy announcements_read on public.cohort_announcements for select to authenticated
  using (cohort_id = (select public.my_cohort_id()) or public.is_facilitator_of(cohort_id) or (select public.is_manager()));
create policy announcements_manage on public.cohort_announcements for all to authenticated
  using (public.is_facilitator_of(cohort_id) or (select public.is_manager()))
  with check (public.is_facilitator_of(cohort_id) or (select public.is_manager()));

-- Daily presence gets its own check-in and register code, even on days without classes.
alter table public.sessions drop constraint sessions_activity_type_check;
alter table public.sessions add constraint sessions_activity_type_check
  check (activity_type in ('microsoft', 'km', 'pm', 'wil', 'other', 'presence'));
create unique index sessions_daily_presence_idx
  on public.sessions (cohort_id, ((starts_at at time zone 'Africa/Johannesburg')::date))
  where activity_type = 'presence';

create function public.start_session_now(
  p_cohort uuid, p_location uuid, p_title text, p_activity text, p_method text, p_end timestamptz
) returns public.sessions language plpgsql set search_path = 'public' as $$
declare v_session public.sessions;
begin
  if p_end is not null and (p_end <= now() or p_end > public.end_of_day_cap(now())) then
    raise exception 'Choose an end time later today' using errcode = '22023';
  end if;
  insert into public.sessions (cohort_id, location_id, facilitator_id, title, activity_type,
    verification_method, starts_at, ends_at, is_active, is_live, open_ended)
  values (p_cohort, p_location, (select auth.uid()), p_title, p_activity,
    p_method, now(), coalesce(p_end, public.end_of_day_cap(now())), true, true, p_end is null)
  returning * into v_session;
  return v_session;
end $$;

revoke execute on function public.start_session_now(uuid, uuid, text, text, text, timestamptz) from public, anon;
grant execute on function public.start_session_now(uuid, uuid, text, text, text, timestamptz) to authenticated;

create or replace function public.staff_mark_attendance(p_session_id uuid, p_learner_id uuid, p_status text,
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
  if p_method = 'evidence' and length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'A reason of at least 10 characters is required for evidence' using errcode = '22023';
  end if;
  if p_method = 'evidence' and p_evidence_path is null then raise exception 'Evidence file is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_learner_id and role = 'learner' and cohort_id = v_s.cohort_id) then
    raise exception 'Learner is not in this session''s cohort' using errcode = '22023'; end if;

  insert into public.attendance (session_id, learner_id, status, source, verification_method_used, note, evidence_path)
  values (p_session_id, p_learner_id, p_status, 'staff', p_method, nullif(trim(p_reason), ''), p_evidence_path)
  on conflict (session_id, learner_id) do update
    set status = excluded.status, source = 'staff', verification_method_used = excluded.verification_method_used,
        note = excluded.note, evidence_path = coalesce(excluded.evidence_path, public.attendance.evidence_path),
        facilitator_verified_by = null, facilitator_verified_at = null
  where length(trim(coalesce(p_reason, ''))) >= 10
  returning * into v_row;
  if not found then
    raise exception 'A reason of at least 10 characters is required for corrections' using errcode = '22023';
  end if;
  return v_row;
end $$;

-- A batch is atomic and uses the same permissions, validations and lock checks as a single mark.
create function public.staff_mark_roster(p_session_id uuid, p_learner_ids uuid[], p_status text, p_reason text default null)
returns int language plpgsql set search_path = 'public' as $$
declare v_learner uuid; v_count int := 0;
begin
  if p_status is null or p_status not in ('present', 'absent') then
    raise exception 'Choose present or absent for the selected learners' using errcode = '22023';
  end if;
  for v_learner in select distinct learner from unnest(p_learner_ids) as ids(learner) order by learner loop
    perform public.staff_mark_attendance(p_session_id, v_learner, p_status, 'manual', p_reason);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

revoke execute on function public.staff_mark_roster(uuid, uuid[], text, text) from public, anon;
grant execute on function public.staff_mark_roster(uuid, uuid[], text, text) to authenticated;

create function public.sick_leave_document_required(p_start date, p_end date)
returns boolean language sql stable set search_path = 'public' as $$
  select public.working_days_between(p_start, p_end) >= 2 or exists (
    select 1 from generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') as days(day)
    where extract(isodow from day) in (1, 5)
      and public.working_days_between(day::date, day::date) = 1
  );
$$;

revoke execute on function public.sick_leave_document_required(date, date) from public, anon;
grant execute on function public.sick_leave_document_required(date, date) to authenticated;

create function public.needs_sick_certificate(p_request public.leave_requests)
returns boolean language sql stable set search_path = 'public' as $$
  select (p_request).attachment_path is null and exists (
    select 1 from public.leave_types where id = (p_request).leave_type_id and upper(code) = 'SL'
  ) and (
    public.sick_leave_document_required((p_request).starts_on, (p_request).ends_on)
    or (
      -- Count consecutive working days even when a learner entered them as separate requests.
      select count(*) > 0 and count(r.attachment_path) = 0
      from public.leave_requests r
      join public.leave_types t on t.id = r.leave_type_id and upper(t.code) = 'SL'
      where r.learner_id = (p_request).learner_id and r.id <> (p_request).id
        and r.status in ('pending', 'approved')
        and (
          (r.ends_on < (p_request).starts_on
            and public.working_days_between(r.ends_on + 1, (p_request).starts_on - 1) = 0)
          or (r.starts_on > (p_request).ends_on
            and public.working_days_between((p_request).ends_on + 1, r.starts_on - 1) = 0)
        )
    )
  );
$$;

revoke execute on function public.needs_sick_certificate(public.leave_requests) from public, anon;
grant execute on function public.needs_sick_certificate(public.leave_requests) to authenticated;

create function public.attach_leave_document(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = 'public' as $$
begin
  if not public.is_learner() then raise exception 'Only learners can attach leave documents' using errcode = '42501'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> (select auth.uid())::text
      or not exists (select 1 from storage.objects where bucket_id = 'leave-documents' and name = p_path) then
    raise exception 'Invalid attachment' using errcode = '22023';
  end if;
  update public.leave_requests set attachment_path = p_path
   where id = p_id and learner_id = (select auth.uid()) and status = 'pending' and attachment_path is null;
  if not found then raise exception 'This request can no longer accept a document' using errcode = '22023'; end if;
end $$;

revoke execute on function public.attach_leave_document(uuid, text) from public, anon;
grant execute on function public.attach_leave_document(uuid, text) to authenticated;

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
  if upper(v_t.code) <> 'SL' and v_t.requires_attachment and p_attachment_path is null then raise exception 'A supporting document is required for this leave type' using errcode = '22023'; end if;
  if p_attachment_path is not null and split_part(p_attachment_path, '/', 1) <> v_uid::text then
    raise exception 'Invalid attachment path' using errcode = '22023';
  end if;
  if upper(v_t.code) = 'SL' and p_attachment_path is not null
      and not exists (select 1 from storage.objects where bucket_id = 'leave-documents' and name = p_attachment_path) then
    raise exception 'Medical certificate upload was not found' using errcode = '22023';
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
    if public.needs_sick_certificate(v_r) then
      raise exception 'The learner must attach a medical certificate before this request can be approved' using errcode = '22023';
    end if;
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

