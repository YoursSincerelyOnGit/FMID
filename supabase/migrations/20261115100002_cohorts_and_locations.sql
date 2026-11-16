-- =====================================================
-- 2. The physical world: cohorts, locations, facilitator links
-- =====================================================

create table public.cohorts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,                 -- e.g. 'FMID Cyber Security 2026'
  starts_on  date,
  ends_on    date,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create table public.locations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  address       text,
  latitude      double precision not null check (latitude  between -90  and 90),
  longitude     double precision not null check (longitude between -180 and 180),
  radius_meters int not null default 100 check (radius_meters between 10 and 10000),
  location_type text not null default 'training_venue'
                  check (location_type in ('training_venue','exam_centre','host_employer','other')),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger locations_touch_updated_at before update on public.locations
  for each row execute function public.touch_updated_at();

-- which facilitators run which cohort
create table public.cohort_facilitators (
  cohort_id      uuid not null references public.cohorts(id)  on delete cascade,
  facilitator_id uuid not null references public.profiles(id) on delete cascade,
  primary key (cohort_id, facilitator_id)
);
create index cohort_facilitators_facilitator_idx on public.cohort_facilitators (facilitator_id);

-- a learner belongs to one cohort
alter table public.profiles
  add constraint profiles_cohort_fk foreign key (cohort_id) references public.cohorts(id) on delete set null;

create function public.is_facilitator_of(p_cohort uuid)
returns boolean language sql stable security definer set search_path = 'public' as $$
  select public.is_facilitator() and exists (
    select 1 from public.cohort_facilitators cf
    where cf.cohort_id = p_cohort and cf.facilitator_id = (select auth.uid()));
$$;
revoke execute on function public.is_facilitator_of(uuid) from public, anon;
grant  execute on function public.is_facilitator_of(uuid) to authenticated;

-- ---------- RLS (a FOR ALL policy covers insert/update/delete) ----------
alter table public.cohorts enable row level security;
alter table public.locations enable row level security;
alter table public.cohort_facilitators enable row level security;

create policy cohorts_read  on public.cohorts for select to authenticated using (true);
create policy cohorts_admin on public.cohorts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy locations_read   on public.locations for select to authenticated using (true);
create policy locations_manage on public.locations for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));

create policy cohort_fac_read on public.cohort_facilitators for select to authenticated
  using (facilitator_id = (select auth.uid()) or (select public.can_read_all()));
create policy cohort_fac_admin on public.cohort_facilitators for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.cohorts, public.locations, public.cohort_facilitators from anon, authenticated;
grant select, insert, update, delete on public.cohorts, public.locations, public.cohort_facilitators to authenticated;
