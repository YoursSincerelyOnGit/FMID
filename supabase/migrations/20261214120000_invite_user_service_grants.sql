-- Allow invite-user to verify the caller and assign the new account's profile.
grant select (id, role, is_active) on public.profiles to service_role;
grant update (role, full_name, cohort_id, joined_on) on public.profiles to service_role;
grant select (id) on public.cohorts to service_role;
