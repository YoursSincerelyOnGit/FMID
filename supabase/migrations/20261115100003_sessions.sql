-- =====================================================
-- 3. The schedule: sessions
-- =====================================================

create table public.sessions (
  id                  uuid primary key default gen_random_uuid(),
  cohort_id           uuid not null references public.cohorts(id)   on delete restrict,
  location_id         uuid not null references public.locations(id) on delete restrict,
  facilitator_id      uuid not null references public.profiles(id)  on delete restrict,
  title               text not null,
  activity_type       text not null default 'other'
                        check (activity_type in ('microsoft','km','pm','wil','other')),
  verification_method text not null default 'geofence'
                        check (verification_method in ('geofence','placement_site','evidence','manual')),
  starts_at           timestamptz not null,
  ends_at             timestamptz not null,
  late_after_minutes  int not null default 15 check (late_after_minutes >= 0),
  is_active           boolean not null default false,   -- is the check-in window open? (cron flips it)
  is_live             boolean not null default false,   -- manual, unscheduled drop-in session
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index sessions_cohort_idx      on public.sessions (cohort_id, starts_at);
create index sessions_facilitator_idx on public.sessions (facilitator_id);
create index sessions_location_idx    on public.sessions (location_id);
create index sessions_active_idx      on public.sessions (starts_at) where is_active;
create trigger sessions_touch_updated_at before update on public.sessions
  for each row execute function public.touch_updated_at();

alter table public.sessions enable row level security;

-- learners: own cohort only. facilitators: their cohorts / own sessions. managers, admin, dedat: all.
create policy sessions_select on public.sessions for select to authenticated using (
  (select public.can_read_all())
  or facilitator_id = (select auth.uid())
  or public.is_facilitator_of(cohort_id)
  or cohort_id = (select public.my_cohort_id())
);
create policy sessions_insert on public.sessions for insert to authenticated with check (
  (public.is_facilitator() and facilitator_id = (select auth.uid()) and public.is_facilitator_of(cohort_id))
  or (select public.is_admin())
);
create policy sessions_update on public.sessions for update to authenticated
  using      ((public.is_facilitator() and facilitator_id = (select auth.uid())) or (select public.is_admin()))
  with check ((public.is_facilitator() and facilitator_id = (select auth.uid()) and public.is_facilitator_of(cohort_id))
              or (select public.is_admin()));
create policy sessions_delete on public.sessions for delete to authenticated
  using ((public.is_facilitator() and facilitator_id = (select auth.uid())) or (select public.is_admin()));

revoke all on public.sessions from anon, authenticated;
grant select, insert, update, delete on public.sessions to authenticated;

-- ---------- bulk scheduling: ONE call, ONE transaction (SECURITY INVOKER => RLS still applies) ----------
create function public.create_sessions(p_rows jsonb)
returns setof public.sessions language sql security invoker set search_path = 'public' as $$
  insert into public.sessions (cohort_id, location_id, facilitator_id, title, activity_type,
                               verification_method, starts_at, ends_at)
  select r.cohort_id, r.location_id, (select auth.uid()), r.title,
         coalesce(r.activity_type,'other'), coalesce(r.verification_method,'geofence'),
         r.starts_at, r.ends_at
  from jsonb_to_recordset(p_rows) as r(cohort_id uuid, location_id uuid, title text,
         activity_type text, verification_method text, starts_at timestamptz, ends_at timestamptz)
  where jsonb_array_length(p_rows) <= 200
  returning *;
$$;

-- ---------- manual drop-in session (is_live) ----------
create function public.start_live_session(p_cohort uuid, p_location uuid, p_title text,
                                          p_activity text default 'other', p_minutes int default 120)
returns public.sessions language sql security invoker set search_path = 'public' as $$
  insert into public.sessions (cohort_id, location_id, facilitator_id, title, activity_type,
                               starts_at, ends_at, is_active, is_live)
  values (p_cohort, p_location, (select auth.uid()), p_title, p_activity,
          now(), now() + make_interval(mins => least(greatest(p_minutes, 15), 600)), true, true)
  returning *;
$$;
revoke execute on function public.create_sessions(jsonb), public.start_live_session(uuid, uuid, text, text, int) from public, anon;
grant  execute on function public.create_sessions(jsonb), public.start_live_session(uuid, uuid, text, text, int) to authenticated;

-- ---------- freeze location geometry while a session is live in it (admin can override) ----------
create function public.protect_active_location_geometry()
returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  if (new.latitude, new.longitude, new.radius_meters) is distinct from (old.latitude, old.longitude, old.radius_meters)
     and not public.is_admin()
     and exists (select 1 from public.sessions s
                 where s.location_id = new.id and s.is_active and s.ends_at > now()) then
    raise exception 'Cannot move or resize a location while a session is active in it'
      using errcode = '42501';
  end if;
  return new;
end $$;
create trigger locations_protect_geometry before update on public.locations
  for each row execute function public.protect_active_location_geometry();
