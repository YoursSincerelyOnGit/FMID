-- Role-based smoke test for the FMID schema. Run against a LOCAL/throwaway db only:
--   psql "$(supabase status -o env | grep DB_URL | cut -d= -f2 | tr -d '"')" -f supabase/tests/rls_smoke.sql
-- Every line labelled 'expect' should behave as described. Inserts fake users; never run on production.
\set ON_ERROR_STOP off
\set VERBOSITY terse
\pset format unaligned
\pset tuples_only on
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-0000000000a1','admin@x'),('00000000-0000-0000-0000-0000000000b1','fac@x'),
 ('00000000-0000-0000-0000-0000000000c1','l1@x'),('00000000-0000-0000-0000-0000000000c2','l2@x'),
 ('00000000-0000-0000-0000-0000000000d1','mgr@x'),('00000000-0000-0000-0000-0000000000e1','dedat@x');
update public.profiles set role='admin' where email='admin@x';
update public.profiles set role='facilitator' where email='fac@x';
update public.profiles set role='manager' where email='mgr@x';
update public.profiles set role='dedat' where email='dedat@x';
insert into public.cohorts (id,name) values ('11111111-1111-1111-1111-111111111111','C1'),('22222222-2222-2222-2222-222222222222','C2');
update public.profiles set cohort_id='11111111-1111-1111-1111-111111111111' where email in ('l1@x','l2@x');
insert into public.locations (id,name,latitude,longitude,radius_meters) values ('33333333-3333-3333-3333-333333333333','Venue',-33.9249,18.4241,100);
insert into public.cohort_facilitators values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-0000000000b1');
insert into public.sessions (id,cohort_id,location_id,facilitator_id,title,starts_at,ends_at,is_active) values
 ('44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-0000000000b1','Today', now()-interval '1 minute', now()+interval '1 hour', true),
 ('55555555-5555-5555-5555-555555555555','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-0000000000b1','Other cohort', now(), now()+interval '1 hour', true);
insert into public.leave_types (id,name,annual_days) values ('66666666-6666-6666-6666-666666666666','Annual',10);

\echo '--- LEARNER l1'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
\echo 'sessions visible (expect 1):'
select count(*) from public.sessions;
\echo 'check-in FAR (expect error ~ m from the site):'
select status from public.mark_attendance('44444444-4444-4444-4444-444444444444', -33.9, 18.4241);
\echo 'check-in other cohort (expect not for your cohort):'
select status from public.mark_attendance('55555555-5555-5555-5555-555555555555', -33.9249, 18.4241);
\echo 'check-in NEAR (expect present):'
select status, round(distance_meters::numeric) from public.mark_attendance('44444444-4444-4444-4444-444444444444', -33.92495, 18.42415);
\echo 'double check-in (expect already recorded):'
select status from public.mark_attendance('44444444-4444-4444-4444-444444444444', -33.9249, 18.4241);
\echo 'direct UPDATE attendance (expect permission denied):'
update public.attendance set status='absent';
\echo 'direct INSERT attendance (expect permission denied):'
insert into public.attendance (session_id,learner_id,status) values ('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c1','present');
\echo 'self-promote role (expect permission denied):'
update public.profiles set role='admin' where id='00000000-0000-0000-0000-0000000000c1';
\echo 'leave 17-18 Nov 2026 (expect row, 2 days):'
select status, working_days from public.request_leave('66666666-6666-6666-6666-666666666666','2026-11-17','2026-11-18','family event');
\echo 'overlapping leave (expect error):'
select 1 from public.request_leave('66666666-6666-6666-6666-666666666666','2026-11-18','2026-11-19','again');
\echo 'too many days (expect not enough leave):'
select 1 from public.request_leave('66666666-6666-6666-6666-666666666666','2027-03-01','2027-03-31','too long');
\echo 'raise an issue, then l2 must not see it:'
insert into public.issues (reporter_id,category,description) values ('00000000-0000-0000-0000-0000000000c1','facilities','Aircon is broken in room 2');
select count(*) from public.issues;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false);
\echo 'l2 sees issues (expect 0), l2 attendance rows visible (expect 0):'
select count(*) from public.issues; select count(*) from public.attendance;
reset role;

\echo '--- MANAGER'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
\echo 'approve leave (expect approved):'
select status from public.decide_leave((select id from public.leave_requests limit 1),'approved','ok');
\echo 'manager direct attendance edit (expect permission denied):'
update public.attendance set status='absent';
\echo 'manager sees issue (expect 1):'
select count(*) from public.issues;
reset role;
\echo 'balance as l1 (expect taken 2, remaining 8):'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select name, taken_days, remaining_days from public.leave_balances;
reset role;

\echo '--- FACILITATOR'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
\echo 'first manual mark l2 without a reason (expect present):'
select status from public.staff_mark_attendance('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c2','present','manual',null);
\echo 'correction without a reason (expect error):'
select 1 from public.staff_mark_attendance('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c2','absent','manual',null);
\echo 'manual mark l2 (expect present/manual):'
select status, verification_method_used from public.staff_mark_attendance('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c2','present','manual','Phone dead, I saw them in class');
\echo 'verify before end (expect error):'
select public.verify_session('44444444-4444-4444-4444-444444444444');
reset role;
-- time passes: session ends 2h ago
alter table public.sessions disable trigger sessions_signoff_lock;
update public.sessions set starts_at=now()-interval '3 hours', ends_at=now()-interval '2 hours' where id='44444444-4444-4444-4444-444444444444';
alter table public.sessions enable trigger sessions_signoff_lock;
select public.close_finished_sessions();
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
\echo 'verify after end (GPS and manual rows may already be verified):'
select public.verify_session('44444444-4444-4444-4444-444444444444');
select signed_at from public.sign_off_session('44444444-4444-4444-4444-444444444444');
reset role;

\echo '--- SIGN-OFF'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false);
select id, period_start from public.sign_off_period('11111111-1111-1111-1111-111111111111',(now() at time zone 'Africa/Johannesburg')::date - 1,(now() at time zone 'Africa/Johannesburg')::date,'Nov') \gset so_
reset role;
select 'locked rows (expect 2):', count(*) from public.attendance where locked_at is not null;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
\echo 'facilitator edits after sign-off (expect locked):'
select 1 from public.staff_mark_attendance('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c2','absent','manual','Correction attempt after lock');
\echo 'facilitator schedules session in signed period (expect locked):'
select 1 from public.create_sessions(jsonb_build_array(jsonb_build_object(
  'cohort_id','11111111-1111-1111-1111-111111111111','location_id','33333333-3333-3333-3333-333333333333',
  'title','x','starts_at',now() - interval '2 hours','ends_at',now() - interval '1 hour')));
reset role;
\echo 'superuser-level update still blocked by trigger (expect locked):'
update public.attendance set status='absent' where learner_id='00000000-0000-0000-0000-0000000000c2';
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
\echo 'admin reopens, then correction works:'
select 1 from public.revoke_signoff((select id from public.signoffs limit 1),'Wrong status for learner two');
select status from public.staff_mark_attendance('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-0000000000c2','late','manual','Correction after reopen ok');
reset role;
\echo '--- DEDAT'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
\echo 'dedat reads attendance (expect 2), cannot check in:'
select count(*) from public.attendance;
select 1 from public.mark_attendance('44444444-4444-4444-4444-444444444444', -33.9249, 18.4241);
reset role;
\echo '--- AUDIT (expect several rows)'
select count(*) from public.attendance_events;
\echo 'audit rows are append-only (expect error):'
delete from public.attendance_events;
