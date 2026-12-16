-- Run on an isolated database after the migrations. All fixtures roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
 ('b7000000-0000-0000-0000-000000000001', 'beta-facilitator@example.test'),
 ('b7000000-0000-0000-0000-000000000002', 'beta-manager@example.test'),
 ('b7000000-0000-0000-0000-000000000003', 'beta-learner@example.test'),
 ('b7000000-0000-0000-0000-000000000004', 'beta-auditor@example.test');
insert into public.cohorts (id, name) values
 ('b7000000-0000-0000-0000-000000000005', 'Beta verification test');
update public.profiles set role = 'facilitator', full_name = 'Test Facilitator' where email = 'beta-facilitator@example.test';
update public.profiles set role = 'manager', full_name = 'Test Manager' where email = 'beta-manager@example.test';
update public.profiles set role = 'dedat' where email = 'beta-auditor@example.test';
update public.profiles set cohort_id = 'b7000000-0000-0000-0000-000000000005' where email = 'beta-learner@example.test';
insert into public.cohort_facilitators (cohort_id, facilitator_id) values
 ('b7000000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001');
insert into public.locations (id, name, latitude, longitude, radius_meters) values
 ('b7000000-0000-0000-0000-000000000006', 'Beta test venue', -33.92, 18.42, 100);
insert into public.sessions (id, cohort_id, location_id, facilitator_id, title, activity_type, starts_at, ends_at)
select 'b7000000-0000-0000-0000-000000000007', 'b7000000-0000-0000-0000-000000000005',
       'b7000000-0000-0000-0000-000000000006', 'b7000000-0000-0000-0000-000000000001', 'Exam', 'microsoft',
       ((current_date - 2) + time '08:00') at time zone 'Africa/Johannesburg',
       ((current_date - 2) + time '09:00') at time zone 'Africa/Johannesburg';
insert into public.attendance (id, session_id, learner_id, status, source, verification_method_used, note)
values ('b7000000-0000-0000-0000-000000000008', 'b7000000-0000-0000-0000-000000000007',
        'b7000000-0000-0000-0000-000000000003', 'present', 'rpc', 'evidence', 'Attended at the exam centre');
insert into public.leave_types (id, name, annual_days) values
 ('b7000000-0000-0000-0000-000000000009', 'Beta annual leave', 1);
insert into public.public_holidays (holiday_on, name) values ('2027-01-01', 'New Year') on conflict do nothing;

set local role authenticated;
do $$
declare
  v_cohort constant uuid := 'b7000000-0000-0000-0000-000000000005';
  v_session constant uuid := 'b7000000-0000-0000-0000-000000000007';
  v_learner constant uuid := 'b7000000-0000-0000-0000-000000000003';
  v_facilitator constant uuid := 'b7000000-0000-0000-0000-000000000001';
  v_manager constant uuid := 'b7000000-0000-0000-0000-000000000002';
  v_type constant uuid := 'b7000000-0000-0000-0000-000000000009';
  v_day constant date := current_date - 2;
  v_leave uuid;
  v_snapshot jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_learner::text, true);
  begin
    perform public.sign_off_session(v_session);
    raise exception 'Learner signed a roster';
  exception when insufficient_privilege then null; end;

  -- Thu 31 December and Mon 4 January are both working days. Friday is a public holiday.
  select id into v_leave from public.request_leave(v_type, '2026-12-31', '2027-01-04', null);
  begin
    perform public.request_leave(v_type, '2027-01-05', '2027-01-05', null);
    raise exception 'Pending days in the second year were ignored';
  exception when invalid_parameter_value then
    if sqlerrm not like '%2027%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform public.decide_leave(v_leave, 'approved');
  begin
    perform public.sign_off_period(v_cohort, v_day, v_day);
    raise exception 'Manager signed without a facilitator signature';
  exception when invalid_parameter_value then
    if sqlerrm not like '%facilitator sign-off%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_facilitator::text, true);
  begin
    perform public.sign_off_session(v_session);
    raise exception 'Facilitator signed with a pending off-site claim';
  exception when invalid_parameter_value then
    if sqlerrm not like '%pending attendance claims%' then raise; end if;
  end;
  perform public.approve_attendance('b7000000-0000-0000-0000-000000000008');
  perform public.sign_off_session(v_session);
  perform public.staff_mark_attendance(v_session, v_learner, 'late', 'manual', 'Verified arrival against exam centre confirmation');
  if exists (select 1 from public.session_signoffs where session_id = v_session) then
    raise exception 'Correction retained a stale facilitator signature';
  end if;
  perform public.sign_off_session(v_session);

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform public.sign_off_period(v_cohort, v_day, v_day);

  perform set_config('request.jwt.claim.sub', 'b7000000-0000-0000-0000-000000000004', true);
  v_snapshot := public.register_snapshot(v_cohort, v_day, v_day);
  if v_snapshot #>> '{sessions,0,session_signoffs,profiles,full_name}' is distinct from 'Test Facilitator'
     or v_snapshot #>> '{signoffs,0,profiles,full_name}' is distinct from 'Test Manager'
     or v_snapshot #>> '{rows,0,status}' is distinct from 'late'
     or v_snapshot #>> '{rows,0,locked}' is distinct from 'true' then
    raise exception 'Reviewer snapshot is missing signed attendance details: %', v_snapshot;
  end if;
end $$;

rollback;
