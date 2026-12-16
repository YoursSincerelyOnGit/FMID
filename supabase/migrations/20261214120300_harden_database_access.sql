-- Trigger functions are internal. PostgreSQL checks privileges when a trigger
-- is created, so existing triggers continue to run when called by table writes.
revoke execute on function
  public.attendance_signoff_lock(),
  public.handle_new_user(),
  public.log_attendance_event(),
  public.protect_active_location_geometry(),
  public.sessions_edit_guard(),
  public.sessions_signoff_lock()
from public, anon, authenticated;

-- Evidence is visible to its learner and to staff/auditors only through an
-- attendance record they can read. Match the owner folder as well as the path.
create index if not exists attendance_evidence_path_idx on public.attendance (evidence_path)
  where evidence_path is not null;
create index if not exists attendance_evidence_paths_idx on public.attendance using gin (evidence_paths);

drop policy evidence_select on storage.objects;
drop policy evidence_select_audit on storage.objects;
create policy evidence_select on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (
    ((select public.is_learner()) and (storage.foldername(name))[1] = (select auth.uid())::text)
    or (
      ((select public.is_staff()) or (select public.can_read_all()))
      and exists (
        select 1 from public.attendance a
        where a.learner_id::text = (storage.foldername(objects.name))[1]
          and (a.evidence_path = objects.name or a.evidence_paths @> array[objects.name])
      )
    )
  )
);

drop policy evidence_insert on storage.objects;
create policy evidence_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'evidence' and (
    ((select public.is_learner()) and (storage.foldername(name))[1] = (select auth.uid())::text)
    or (
      ((select public.is_admin()) or (select public.is_facilitator()))
      and exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(objects.name))[1] and p.role = 'learner'
          and (
            (select public.is_admin()) or public.is_facilitator_of(p.cohort_id)
            or exists (select 1 from public.attendance a where a.learner_id = p.id)
          )
      )
    )
  )
);

-- Medical certificates stay available to their active learner and managers.
drop policy leave_docs_insert on storage.objects;
create policy leave_docs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'leave-documents' and (select public.is_learner())
    and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy leave_docs_select on storage.objects;
create policy leave_docs_select on storage.objects for select to authenticated using (
  bucket_id = 'leave-documents' and (
    ((select public.is_learner()) and (storage.foldername(name))[1] = (select auth.uid())::text)
    or (select public.is_manager())
  )
);
