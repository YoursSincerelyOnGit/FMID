-- =====================================================
-- 6. Storage. Two PRIVATE buckets, files live under <user-id>/...
--   evidence         attendance proof (exam bookings, certificates). Staff can read.
--   leave-documents  medical certificates etc. Only the owner + managers/admins (POPIA).
-- No UPDATE/DELETE policies => uploads are immutable.
-- =====================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('evidence',        'evidence',        false, 5242880, array['application/pdf','image/jpeg','image/png']),
  ('leave-documents', 'leave-documents', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy evidence_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_facilitator()) or (select public.is_admin())));   -- facilitators upload certificate photos for learners
create policy evidence_select on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_staff())));

create policy leave_docs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'leave-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy leave_docs_select on storage.objects for select to authenticated using (
  bucket_id = 'leave-documents' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_manager())));
