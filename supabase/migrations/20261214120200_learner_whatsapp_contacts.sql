create table public.learner_whatsapp_contacts (
  learner_id uuid primary key references public.profiles(id) on delete cascade,
  phone_number text not null check (phone_number ~ '^[1-9][0-9]{6,14}$')
);

alter table public.learner_whatsapp_contacts enable row level security;
revoke all on public.learner_whatsapp_contacts from public, anon, authenticated;
grant select, insert, update, delete on public.learner_whatsapp_contacts to authenticated;

create policy learner_whatsapp_staff on public.learner_whatsapp_contacts
for all to authenticated using (
  exists (
    select 1 from public.profiles p
    where p.id = learner_id and p.role = 'learner'
      and (public.is_manager() or public.is_facilitator_of(p.cohort_id))
  )
) with check (
  exists (
    select 1 from public.profiles p
    where p.id = learner_id and p.role = 'learner' and p.is_active
      and (public.is_manager() or public.is_facilitator_of(p.cohort_id))
  )
);
