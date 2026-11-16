-- Extra checks for 20261115100009_fixes_after_review.sql
-- Run AFTER rls_smoke.sql on the same throwaway database (re-uses its fixture users/cohort/venue):
--   psql "$DB_URL" -f supabase/tests/rls_smoke.sql
--   psql "$DB_URL" -f supabase/tests/rls_smoke_fixes.sql
-- NOTE: written alongside the migration but NOT executed in the environment that produced it. Run it and read every 'expect'.
\set ON_ERROR_STOP off
\set VERBOSITY terse
\pset format unaligned
\pset tuples_only on

insert into auth.users (id,email) values ('00000000-0000-0000-0000-0000000000c3','l3@x');
-- a past session (last week's Wednesday 08:00-10:00 SAST) in cohort 1
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at)
select '77777777-7777-7777-7777-777777777777','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
       '00000000-0000-0000-0000-0000000000b1','Past',
       ((date_trunc('week', current_date)::date - 5)::text || ' 08:00+02')::timestamptz,
       ((date_trunc('week', current_date)::date - 5)::text || ' 10:00+02')::timestamptz;

\echo '--- LATE JOINER: l3 joins cohort today, past session must NOT create an absence for l3'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
select cohort_id is not null as assigned, joined_on from public.admin_update_profile('00000000-0000-0000-0000-0000000000c3','{"cohort_id":"11111111-1111-1111-1111-111111111111"}'::jsonb);
reset role;
select public.fill_session_attendance('77777777-7777-7777-7777-777777777777');
\echo 'rows for l3 (expect 0) and l1 (expect 1, status absent):'
select count(*) from public.attendance where session_id='77777777-7777-7777-7777-777777777777' and learner_id='00000000-0000-0000-0000-0000000000c3';
select status from public.attendance where session_id='77777777-7777-7777-7777-777777777777' and learner_id='00000000-0000-0000-0000-0000000000c1';

\echo '--- RETROACTIVE LEAVE: l1 asks for leave covering that past day, manager approves => absent becomes on_leave'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select status, working_days from public.request_leave('66666666-6666-6666-6666-666666666666', date_trunc('week', current_date)::date - 5, date_trunc('week', current_date)::date - 5, 'retro');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select status from public.decide_leave((select id from public.leave_requests where reason='retro'),'approved','ok');
reset role;
\echo 'status now (expect on_leave):'
select status from public.attendance where session_id='77777777-7777-7777-7777-777777777777' and learner_id='00000000-0000-0000-0000-0000000000c1';

\echo '--- DEDAT privacy: leave_requests hidden (expect 0), leave_register visible (expect >=1)'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
select count(*) from public.leave_requests;
select count(*) from public.leave_register;
reset role;

\echo '--- REGISTER RPC as manager (expect rows):'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select count(*) from public.register_rows('11111111-1111-1111-1111-111111111111', current_date - 14, current_date + 1);
reset role;

\echo '--- SESSION WINDOW: facilitator cannot flip is_active directly (expect permission denied)'
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at,is_active)
values ('88888888-8888-8888-8888-888888888888','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Soon', now()+interval '1 minute', now()+interval '2 hours', true);
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
update public.sessions set is_active = false where id='88888888-8888-8888-8888-888888888888';
\echo 'close through the RPC (expect is_active=f, closed_at set):'
select is_active, closed_at is not null from public.set_session_window('88888888-8888-8888-8888-888888888888', false);
reset role;
select public.open_due_sessions();
\echo 'cron must NOT reopen a closed session (expect f):'
select is_active from public.sessions where id='88888888-8888-8888-8888-888888888888';

\echo '--- DELETE a session that has attendance (expect error)'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
delete from public.sessions where id='77777777-7777-7777-7777-777777777777';
reset role;

\echo '--- EVIDENCE self-submit'
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,verification_method,starts_at,ends_at,is_active)
values ('99999999-9999-9999-9999-999999999999','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',
        '00000000-0000-0000-0000-0000000000b1','Exam','evidence', now()-interval '5 minutes', now()+interval '2 hours', true);
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false);
\echo 'foreign folder path (expect error):'
select 1 from public.submit_evidence('99999999-9999-9999-9999-999999999999','00000000-0000-0000-0000-0000000000c1/proof.pdf');
\echo 'own folder (expect present / evidence):'
select status, verification_method_used from public.submit_evidence('99999999-9999-9999-9999-999999999999','00000000-0000-0000-0000-0000000000c2/proof.pdf');
\echo 'GPS check-in on an evidence session (expect error):'
select 1 from public.mark_attendance('99999999-9999-9999-9999-999999999999', -33.9249, 18.4241);
reset role;
