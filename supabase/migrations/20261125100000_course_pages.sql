-- =====================================================
-- Course pages: what a learner sees at the top of "Today".
-- A "course" in the app is a cohort. The admin writes this when creating (or later editing) the cohort.
--   course_title   big heading on the learner hero, e.g. 'AI Software development'. Falls back to the cohort name.
--   welcome_text   the bold line under it, e.g. 'Welcome to this lesson on ...'
--   description    the paragraph. Blank lines separate paragraphs.
--   objectives     the "Objectives" list shown under the hero (one text per item)
--   cover_path     optional hero photo in the public 'course-covers' bucket
-- Cohorts are already admin-write / everyone-read (cohorts_admin, cohorts_read), so no new table policy is needed.
-- =====================================================

alter table public.cohorts
  add column course_title text check (course_title is null or char_length(course_title) <= 120),
  add column welcome_text text check (welcome_text is null or char_length(welcome_text) <= 240),
  add column description  text check (description  is null or char_length(description)  <= 2000),
  add column objectives   text[] not null default '{}' check (cardinality(objectives) <= 12),
  add column cover_path   text;

-- Cover photos are marketing imagery, not personal data, so the bucket is public-read.
-- Only admins can add, replace or remove them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('course-covers', 'course-covers', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy course_covers_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'course-covers' and (select public.is_admin()));
create policy course_covers_update on storage.objects for update to authenticated
  using (bucket_id = 'course-covers' and (select public.is_admin()))
  with check (bucket_id = 'course-covers' and (select public.is_admin()));
create policy course_covers_delete on storage.objects for delete to authenticated
  using (bucket_id = 'course-covers' and (select public.is_admin()));
