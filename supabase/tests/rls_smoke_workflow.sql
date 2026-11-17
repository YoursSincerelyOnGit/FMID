-- Checks for 20261117100000_workflow_update.sql. Run AFTER rls_smoke.sql (re-uses its fixture users, cohort, venue).
--   psql "$DB_URL" -f supabase/tests/rls_smoke.sql
--   psql "$DB_URL" -f supabase/tests/rls_smoke_fixes.sql
--   psql "$DB_URL" -f supabase/tests/rls_smoke_workflow.sql
-- Fixture ids: l1/l2 learners ...c1/c2, facilitator ...b1, manager ...d1, admin ...a1, dedat ...e1, cohort 1111.., venue 3333..
-- NOTE: written with the migration but not executed where it was authored. Read every "expect".
\set ON_ERROR_STOP off
\set VERBOSITY terse
\pset format unaligned
\pset tuples_only on

\echo '--- A. AUTO-VERIFICATION'
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,verification_method,starts_at,ends_at,is_active)
values ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Evidence exam','evidence', now()-interval '5 minutes', now()+interval '2 hours', true);
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select status, facilitator_verified_at is null as needs_review from public.submit_evidence('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1/p.pdf');
\echo '^ expect: present | t   (learner evidence needs the facilitator)'
reset role;
-- a system absence is verified immediately
select public.fill_session_attendance('aaaaaaaa-0000-0000-0000-000000000001');
\echo 'system rows needing review (expect 0):'
select count(*) from public.attendance where session_id='aaaaaaaa-0000-0000-0000-000000000001' and source='system' and facilitator_verified_at is null;
-- facilitator-made row is verified by the facilitator
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select status, facilitator_verified_by is not null as by_facilitator from public.staff_mark_attendance('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c2','present','manual','Phone died, seen in class');
\echo '^ expect: present | t'
reset role;

\echo '--- A2. verify_sessions: running session is skipped, ended one is processed'
update public.sessions set starts_at = now()-interval '3 hours', ends_at = now()-interval '1 hour' where id='aaaaaaaa-0000-0000-0000-000000000001';
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at)
values ('aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Still running', now()-interval '1 hour', now()+interval '3 hours');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select public.verify_sessions(array['aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002']::uuid[]);
\echo '^ expect: sessions_done 1, sessions_skipped 1, records_verified >= 1'
reset role;
\echo 'pending left in session 1 (expect 0):'
select count(*) from public.attendance where session_id='aaaaaaaa-0000-0000-0000-000000000001' and facilitator_verified_at is null;
\echo 'learner calling verify_sessions (expect error Not allowed):'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select public.verify_sessions(array['aaaaaaaa-0000-0000-0000-000000000002']::uuid[]);
reset role;

\echo '--- B. OPEN-ENDED SESSIONS'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select open_ended, ends_at > now() as has_cap from public.create_sessions(jsonb_build_array(jsonb_build_object(
  'cohort_id','11111111-1111-1111-1111-111111111111','location_id','33333333-3333-3333-3333-333333333333','title','Open day',
  'starts_at', now()+interval '10 minutes')));
\echo '^ expect: t | t   (no ends_at supplied, safety cap set)'
select open_ended, is_live, is_active from public.start_live_session('11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333','Drop-in','other');
\echo '^ expect: t | t | t   (no minutes = open-ended)'
-- end it manually: ends_at moves to now and absentees are recorded immediately
select is_active, ends_at <= now() as ended from public.set_session_window((select id from public.sessions where title='Drop-in' order by created_at desc limit 1), false);
\echo '^ expect: f | t'
reset role;
\echo 'absence rows created for the ended drop-in (expect 2 = l1 + l2):'
select count(*) from public.attendance a join public.sessions s on s.id=a.session_id where s.title='Drop-in';

\echo '--- C. LOCATIONS'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
insert into public.locations (name, latitude, longitude, radius_meters) values ('Fac venue', -28.7, 24.7, 200);
\echo '^ expect: INSERT 1 (facilitator can add)'
insert into public.locations (name, latitude, longitude, radius_meters) values ('Too wide', -28.7, 24.7, 800);
\echo '^ expect: error (radius > 500 for facilitators)'
select created_by = '00000000-0000-0000-0000-0000000000b1' as stamped from public.locations where name='Fac venue';
\echo '^ expect: t'
update public.locations set radius_meters = 150 where name='Fac venue';
\echo '^ expect: UPDATE 1 (own location)'
update public.locations set radius_meters = 150 where id='33333333-3333-3333-3333-333333333333';
\echo '^ expect: UPDATE 0 (not theirs)'
delete from public.locations where name='Fac venue';
\echo '^ expect: DELETE 0 (facilitators cannot delete)'
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
delete from public.locations where name='Fac venue';
\echo '^ expect: DELETE 1 (admin)'
delete from public.locations where id='33333333-3333-3333-3333-333333333333';
\echo '^ expect: error foreign key (location is used by sessions: deactivate instead)'
reset role;
