-- LOCAL / STAGING demo data only (supabase db reset). Never run against production.
-- Coordinates are PLACEHOLDERS (Kimberley centre): replace with real venues in the Locations page.
-- Entitlements are PLACEHOLDERS until the learnership agreement is confirmed with the PM.
insert into public.cohorts (id, name, starts_on, ends_on) values
  ('11111111-1111-1111-1111-111111111111', 'FMID Cyber Security 2026 (Demo)', '2026-11-01', '2027-10-31');

insert into public.locations (id, name, address, latitude, longitude, radius_meters, location_type) values
  ('33333333-3333-3333-3333-333333333333', 'Main Training Venue (placeholder)', 'TBC', -28.7282, 24.7499, 100, 'training_venue'),
  ('33333333-3333-3333-3333-333333333334', 'Exam Centre (placeholder)',         'TBC', -28.7400, 24.7600, 150, 'exam_centre'),
  ('33333333-3333-3333-3333-333333333335', 'Host Employer A (placeholder)',     'TBC', -28.7300, 24.7700, 100, 'host_employer');

-- accrual_days_worked: 1 day of leave per N days worked (null = fixed annual_days per calendar year)
insert into public.leave_types (name, code, category, annual_days, accrual_days_worked, counts_against_balance, requires_attachment) values
  ('Annual Leave',          'AL', 'ordinary', 15,   17, true,  false),
  ('Sick Leave',            'SL', 'ordinary', 10,   26, true,  true),
  ('Family Responsibility', 'FR', 'ordinary',  3, null, true,  false),
  ('Maternity Leave',       'ML', 'extended',  0, null, false, true);
-- Unpaid Leave is created by migration 20261124110000 before Annual Leave exists here: link it now
update public.leave_types set only_after_type_id = (select id from public.leave_types where code = 'AL' limit 1)
 where name = 'Unpaid Leave' and only_after_type_id is null;

insert into public.public_holidays (holiday_on, name) values
  ('2026-12-16', 'Day of Reconciliation'), ('2026-12-25', 'Christmas Day'), ('2026-12-26', 'Day of Goodwill'),
  ('2027-01-01', 'New Year''s Day'), ('2027-03-22', 'Human Rights Day'), ('2027-03-26', 'Good Friday'),
  ('2027-03-29', 'Family Day'), ('2027-04-27', 'Freedom Day'), ('2027-05-01', 'Workers'' Day')
on conflict do nothing;
-- Create demo users in the app (Users > Invite), or in local Studio, then set roles on the Users page.
