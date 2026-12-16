-- Run on an isolated database after migrations. The test rolls back every fixture.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('fa000000-0000-0000-0000-000000000001', 'feedback-facilitator@example.test'),
  ('fa000000-0000-0000-0000-000000000002', 'feedback-manager@example.test'),
  ('fa000000-0000-0000-0000-000000000003', 'feedback-learner@example.test'),
  ('fa000000-0000-0000-0000-000000000004', 'feedback-other-learner@example.test'),
  ('fa000000-0000-0000-0000-000000000005', 'feedback-second-learner@example.test');
insert into public.cohorts (id, name) values
  ('fa000000-0000-0000-0000-000000000006', 'Feedback test cohort'),
  ('fa000000-0000-0000-0000-000000000007', 'Other feedback test cohort');
update public.profiles set role = 'facilitator' where email = 'feedback-facilitator@example.test';
update public.profiles set role = 'manager' where email = 'feedback-manager@example.test';
update public.profiles set cohort_id = 'fa000000-0000-0000-0000-000000000006'
where email in ('feedback-learner@example.test', 'feedback-second-learner@example.test');
update public.profiles set cohort_id = 'fa000000-0000-0000-0000-000000000007'
where email = 'feedback-other-learner@example.test';
insert into public.cohort_facilitators (cohort_id, facilitator_id)
values ('fa000000-0000-0000-0000-000000000006', 'fa000000-0000-0000-0000-000000000001');
insert into public.locations (id, name, latitude, longitude, radius_meters)
values ('fa000000-0000-0000-0000-000000000008', 'Feedback test venue', -33.92, 18.42, 100);
insert into public.leave_types (id, name, code, annual_days, requires_attachment)
values ('fa000000-0000-0000-0000-000000000009', 'Feedback sick leave', 'SL', 10, true);
insert into storage.objects (bucket_id, name)
values
  ('leave-documents', 'fa000000-0000-0000-0000-000000000003/test.pdf'),
  ('evidence', 'fa000000-0000-0000-0000-000000000003/linked.pdf'),
  ('evidence', 'fa000000-0000-0000-0000-000000000003/unlinked.pdf');

set local role authenticated;
do $$
declare
  v_facilitator constant uuid := 'fa000000-0000-0000-0000-000000000001';
  v_manager constant uuid := 'fa000000-0000-0000-0000-000000000002';
  v_learner constant uuid := 'fa000000-0000-0000-0000-000000000003';
  v_outsider constant uuid := 'fa000000-0000-0000-0000-000000000004';
  v_second constant uuid := 'fa000000-0000-0000-0000-000000000005';
  v_cohort constant uuid := 'fa000000-0000-0000-0000-000000000006';
  v_venue constant uuid := 'fa000000-0000-0000-0000-000000000008';
  v_sick constant uuid := 'fa000000-0000-0000-0000-000000000009';
  v_session public.sessions;
  v_remote public.sessions;
  v_mark public.attendance;
  v_leave public.leave_requests;
  v_split public.leave_requests;
  v_updated int;
begin
  if public.working_days_between('2026-12-14', '2026-12-28') <> 9
     or public.working_days_between('2027-12-27', '2027-12-27') <> 0 then
    raise exception 'Public holidays were not excluded from leave';
  end if;
  if not public.sick_leave_document_required('2026-12-14', '2026-12-14')
     or not public.sick_leave_document_required('2026-12-17', '2026-12-18')
     or public.sick_leave_document_required('2026-12-15', '2026-12-16') then
    raise exception 'Sick certificate conditions are incorrect';
  end if;

  perform set_config('request.jwt.claim.sub', v_facilitator::text, true);
  insert into public.cohort_announcements (cohort_id, message) values (v_cohort, 'Test announcement');
  select * into v_session from public.start_session_now(v_cohort, v_venue, 'Daily presence', 'presence', 'manual', null);
  if not (v_session.is_active and v_session.open_ended and v_session.activity_type = 'presence') then
    raise exception 'Immediate daily presence check-in was not opened';
  end if;
  begin
    perform public.staff_mark_roster(v_session.id, array[v_learner, v_outsider], 'present');
    raise exception 'Out-of-cohort learner was marked';
  exception when invalid_parameter_value then null; end;
  if exists (select 1 from public.attendance where session_id = v_session.id) then
    raise exception 'Failed batch left a partial mark';
  end if;
  select public.staff_mark_roster(v_session.id, array[v_learner, v_second], 'present') into v_updated;
  if v_updated <> 2 then raise exception 'Expected two initial marks'; end if;
  begin
    perform public.staff_mark_roster(v_session.id, array[v_learner, v_second], 'absent');
    raise exception 'Corrections accepted without a reason';
  exception when invalid_parameter_value then null; end;

  perform public.staff_mark_attendance(v_session.id, v_learner, 'present', 'evidence',
    'Verified with uploaded evidence', v_learner::text || '/linked.pdf');
  if not exists (select 1 from storage.objects where bucket_id = 'evidence' and name = v_learner::text || '/linked.pdf')
      or exists (select 1 from storage.objects where bucket_id = 'evidence' and name = v_learner::text || '/unlinked.pdf')
      or exists (select 1 from storage.objects where bucket_id = 'leave-documents' and name = v_learner::text || '/test.pdf') then
    raise exception 'Facilitator storage access does not match the roster';
  end if;

  select * into v_remote from public.start_session_now(v_cohort, null, 'Remote class', 'other', 'remote', null);
  perform set_config('request.jwt.claim.sub', v_outsider::text, true);
  if exists (select 1 from storage.objects where bucket_id = 'evidence' and name = v_learner::text || '/linked.pdf') then
    raise exception 'Learner can read another learner''s evidence';
  end if;
  begin
    perform public.mark_attendance(v_remote.id, null, null);
    raise exception 'Learner checked in remotely to another cohort';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from public.cohort_announcements where cohort_id = v_cohort) then
    raise exception 'Learner can see another cohort announcement';
  end if;
  perform set_config('request.jwt.claim.sub', v_learner::text, true);
  if not exists (select 1 from storage.objects where bucket_id = 'leave-documents' and name = v_learner::text || '/test.pdf') then
    raise exception 'Learner cannot access their own medical certificate';
  end if;
  select * into v_mark from public.mark_attendance(v_remote.id, null, null);
  if v_mark.verification_method_used <> 'remote' or v_mark.marked_lat is not null
      or v_mark.marked_lng is not null or v_mark.facilitator_verified_at is not null then
    raise exception 'Remote check-in should store no GPS and await approval';
  end if;
  if not exists (select 1 from public.cohort_announcements where cohort_id = v_cohort) then
    raise exception 'Learner cannot see their cohort announcement';
  end if;
  select * into v_leave from public.request_leave(v_sick, '2026-12-14', '2026-12-14', null);
  if not public.needs_sick_certificate(v_leave) then raise exception 'Monday request should need a certificate'; end if;
  select * into v_split from public.request_leave(v_sick, '2026-12-01', '2026-12-01', null);
  if public.needs_sick_certificate(v_split) then raise exception 'Single Tuesday should not need a certificate'; end if;
  perform public.request_leave(v_sick, '2026-12-02', '2026-12-02', null);
  if not public.needs_sick_certificate(v_split) then raise exception 'Consecutive requests should need a certificate'; end if;

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  begin
    perform public.decide_leave(v_leave.id, 'approved');
    raise exception 'Approval accepted without the required certificate';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub', v_learner::text, true);
  perform public.attach_leave_document(v_leave.id, v_learner::text || '/test.pdf');
  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  select * into v_leave from public.decide_leave(v_leave.id, 'approved');
  if v_leave.status <> 'approved' then raise exception 'Approval failed after attaching the certificate'; end if;
end $$;

rollback;
