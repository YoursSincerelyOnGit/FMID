-- =====================================================
-- 1. Foundation & identity
-- profiles (1-to-1 with auth.users), role helpers, signup trigger.
-- Roles are text + CHECK (not ENUM) so adding a role later is one
-- small migration instead of an ALTER TYPE headache.
-- =====================================================

create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text,
  email          text,
  role           text not null default 'learner'
                   check (role in ('learner','facilitator','manager','admin','dedat')),
  cohort_id      uuid,                       -- FK added in migration 2 (a learner belongs to ONE cohort)
  is_active      boolean not null default true,  -- ban without deleting history
  deactivated_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index profiles_role_idx   on public.profiles (role);
create index profiles_cohort_idx on public.profiles (cohort_id);

create function public.touch_updated_at()
returns trigger language plpgsql set search_path = 'public' as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ---------- role helpers (SECURITY DEFINER, pinned search_path, active users only) ----------
create function public.has_role(p_roles text[])
returns boolean language sql stable security definer set search_path = 'public' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active and p.role = any (p_roles)
  );
$$;
create function public.is_admin()       returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['admin']) $$;
create function public.is_manager()     returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['manager','admin']) $$;
create function public.is_facilitator() returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['facilitator']) $$;
create function public.is_learner()     returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['learner']) $$;
create function public.is_staff()       returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['facilitator','manager','admin']) $$;
-- everyone who may READ across cohorts (DEDAT is read-only)
create function public.can_read_all()   returns boolean language sql stable security definer set search_path = 'public' as $$ select public.has_role(array['manager','admin','dedat']) $$;
create function public.my_cohort_id()   returns uuid language sql stable security definer set search_path = 'public' as $$
  select cohort_id from public.profiles where id = (select auth.uid()) and is_active $$;

revoke execute on function public.has_role(text[]), public.is_admin(), public.is_manager(),
  public.is_facilitator(), public.is_learner(), public.is_staff(), public.can_read_all(),
  public.my_cohort_id() from public, anon;
grant execute on function public.has_role(text[]), public.is_admin(), public.is_manager(),
  public.is_facilitator(), public.is_learner(), public.is_staff(), public.can_read_all(),
  public.my_cohort_id() to authenticated;

-- ---------- signup trigger: every new auth user gets a 'learner' profile ----------
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = 'public' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), new.email), new.email);
  return new;   -- role is NEVER read from user metadata
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RLS ----------
alter table public.profiles enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()) or (select public.can_read_all()));

create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Column-level grants: the API can only ever change full_name.
-- role / cohort / is_active change only through admin_update_profile().
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

create function public.admin_update_profile(p_id uuid, p_patch jsonb)
returns public.profiles language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_row public.profiles;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('role','cohort_id','is_active')) then
    raise exception 'Unknown field in patch' using errcode = '22023';
  end if;
  if not public.is_admin() and (p_patch ? 'role' or p_patch ? 'is_active') then
    raise exception 'Only admins can change role or status' using errcode = '42501';
  end if;
  if p_id = v_uid and (p_patch ? 'role' or p_patch ? 'is_active') then
    raise exception 'You cannot change your own role or status' using errcode = '42501';
  end if;
  update public.profiles set
    role           = coalesce(p_patch->>'role', role),
    cohort_id      = case when p_patch ? 'cohort_id' then nullif(p_patch->>'cohort_id','')::uuid else cohort_id end,
    is_active      = coalesce((p_patch->>'is_active')::boolean, is_active),
    deactivated_at = case when p_patch ? 'is_active'
                          then case when (p_patch->>'is_active')::boolean then null else now() end
                          else deactivated_at end
  where id = p_id returning * into v_row;
  if not found then raise exception 'User not found' using errcode = 'P0002'; end if;
  return v_row;
end $$;
revoke execute on function public.admin_update_profile(uuid, jsonb) from public, anon;
grant  execute on function public.admin_update_profile(uuid, jsonb) to authenticated;
