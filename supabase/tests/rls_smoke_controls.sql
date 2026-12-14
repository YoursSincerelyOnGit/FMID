-- Checks for 20261119100000_facilitator_controls.sql. Run AFTER rls_smoke.sql, rls_smoke_fixes.sql, rls_smoke_workflow.sql.
--   psql "$DB_URL" -f supabase/tests/rls_smoke_controls.sql
-- Fixture ids as in rls_smoke.sql: l1/l2 learners ...c1/c2 (cohort 1111), facilitator ...b1, manager ...d1, admin ...a1, venue 3333 (-33.9249, 18.4241, 100 m).
-- NOTE: written with the migration but not executed where it was authored. Read every "expect".
\set ON_ERROR_STOP off
\set VERBOSITY terse
\pset format unaligned
\pset tuples_only on

\echo '--- A. FACILITATOR CAN DELETE THEIR OWN LOCATION'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
insert into public.locations (id, name, latitude, longitude, radius_meters) values ('33333333-3333-3333-3333-333333333399','Fac temp venue', -28.7, 24.7, 100);
delete from public.locations where id='33333333-3333-3333-3333-333333333399';
\echo '^ expect: INSERT 1 then DELETE 1 (own location)'
reset role;

\echo '--- B. OFF-SITE CLAIM'
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,verification_method,starts_at,ends_at,is_active)
values ('bbbbbbbb-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Geofence class','geofence', now()-interval '5 minutes', now()+interval '2 hours', true);
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select public.submit_offsite_claim('bbbbbbbb-0000-0000-0000-000000000001','short');
\echo '^ expect: error (reason shorter than 10 characters)'
select public.submit_offsite_claim('bbbbbbbb-0000-0000-0000-000000000001','Taxi broke down, I am at the depot', array['00000000-0000-0000-0000-0000000000c2/x.pdf']);
\echo '^ expect: error (file not in own folder)'
select public.submit_offsite_claim('bbbbbbbb-0000-0000-0000-000000000001','I am actually at the venue today', '{}', -33.9249, 18.4241);
\echo '^ expect: error (inside the geofence: use normal check-in)'
select status, verification_method_used, facilitator_verified_at is null as needs_review, distance_meters > 100 as far, array_length(evidence_paths,1) as files
  from public.submit_offsite_claim('bbbbbbbb-0000-0000-0000-000000000001','Taxi broke down, I am at the depot',
       array['00000000-0000-0000-0000-0000000000c1/a.jpg','00000000-0000-0000-0000-0000000000c1/b.pdf'], -33.95, 18.50);
\echo '^ expect: present | evidence | t | t | 2   (pending the facilitator)'
select public.submit_offsite_claim('bbbbbbbb-0000-0000-0000-000000000001','Second attempt for the same session');
\echo '^ expect: error Attendance already recorded'
reset role;

\echo '--- C. APPROVE ONE RECORD'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false);
select public.approve_attendance((select id from public.attendance where session_id='bbbbbbbb-0000-0000-0000-000000000001' limit 1));
\echo '^ expect: error Not allowed (a learner cannot approve)'
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select facilitator_verified_at is not null as approved, facilitator_verified_by is not null as by_facilitator
  from public.approve_attendance((select id from public.attendance where session_id='bbbbbbbb-0000-0000-0000-000000000001' limit 1));
\echo '^ expect: t | t   (session is still running: approving one row does not need it to have ended)'
reset role;

\echo '--- D. EDITING A SESSION'
insert into public.locations (id,name,latitude,longitude,radius_meters) values ('33333333-3333-3333-3333-333333333334','Other venue',-33.93,18.43,100);
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at)
values ('bbbbbbbb-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Tomorrow class', now()+interval '1 day', now()+interval '1 day 2 hours');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
update public.sessions set location_id='33333333-3333-3333-3333-333333333334', title='Tomorrow (moved)' where id='bbbbbbbb-0000-0000-0000-000000000002';
\echo '^ expect: UPDATE 1 (location changed before the session starts)'
update public.sessions set location_id='33333333-3333-3333-3333-333333333334' where id='bbbbbbbb-0000-0000-0000-000000000001';
\echo '^ expect: error (session already started and has a record)'
update public.sessions set title='Geofence class (renamed)' where id='bbbbbbbb-0000-0000-0000-000000000001';
\echo '^ expect: UPDATE 1 (title may change any time)'
reset role;

\echo '--- E. SESSIONS CLOSE THEMSELVES'
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at,is_active)
values ('bbbbbbbb-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Finished but still open', now()-interval '2 hours', now()-interval '1 minute', true);
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select public.sweep_sessions();
reset role;
select is_active, closed_at is not null as closed from public.sessions where id='bbbbbbbb-0000-0000-0000-000000000003';
\echo '^ expect: f | t'
select count(*) from public.attendance where session_id='bbbbbbbb-0000-0000-0000-000000000003';
\echo '^ expect: 2 (absent rows for l1 and l2)'

\echo '--- F. SIGN-OFF LOCKS THE PAST ONLY'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select public.sign_off_period('11111111-1111-1111-1111-111111111111', current_date, current_date + 5);
\echo '^ expect: error You can only sign off days up to today'
select period_start, period_end from public.sign_off_period('11111111-1111-1111-1111-111111111111', current_date - 3000, current_date - 2990);
\echo '^ expect: error There are no sessions in this period'
reset role;
insert into public.sessions (id, cohort_id, location_id, facilitator_id, title, starts_at, ends_at)
values ('bbbbbbbb-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Historical class',now() - interval '2995 days',now() - interval '2995 days' + interval '1 hour');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select public.sign_off_session('bbbbbbbb-0000-0000-0000-000000000004');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select period_start, period_end from public.sign_off_period('11111111-1111-1111-1111-111111111111', current_date - 3000, current_date - 2990);
\echo '^ expect: one row for the period containing a signed historical class'
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select title from public.create_sessions(jsonb_build_array(jsonb_build_object(
  'cohort_id','11111111-1111-1111-1111-111111111111','location_id','33333333-3333-3333-3333-333333333333','title','Next week',
  'starts_at', now()+interval '7 days', 'ends_at', now()+interval '7 days 2 hours')));
\echo '^ expect: Next week   (upcoming sessions are never blocked by a sign-off)'
select title from public.create_sessions(jsonb_build_array(jsonb_build_object(
  'cohort_id','11111111-1111-1111-1111-111111111111','location_id','33333333-3333-3333-3333-333333333333','title','Back in time',
  'starts_at', now() - interval '2995 days', 'ends_at', now() - interval '2995 days' + interval '2 hours')));
\echo '^ expect: error This period has been signed off and is locked (past days stay locked)'
reset role;
