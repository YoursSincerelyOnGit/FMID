-- =====================================================
-- 5. The "why": leave & issues
-- Leave is computed on read (balance = entitlement - approved), so it can never drift.
-- =====================================================

create table public.leave_types (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null unique,
  category              text not null default 'ordinary' check (category in ('ordinary','extended')),
  annual_days           numeric(5,1) not null default 0 check (annual_days >= 0),
  counts_against_balance boolean not null default true,
  requires_attachment   boolean not null default false,
  is_active             boolean not null default true
);
create table public.public_holidays (
  holiday_on date primary key,
  name       text not null
);
create table public.leave_requests (
  id              uuid primary key default gen_random_uuid(),
  learner_id      uuid not null references public.profiles(id)    on delete restrict,
  leave_type_id   uuid not null references public.leave_types(id) on delete restrict,
  starts_on       date not null,
  ends_on         date not null,
  working_days    int  not null check (working_days > 0),
  reason          text,
  attachment_path text,
  status          text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by      uuid references public.profiles(id) on delete set null,
  decided_at      timestamptz,
  decision_note   text,
  created_at      timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index leave_requests_learner_idx on public.leave_requests (learner_id, starts_on);
create index leave_requests_type_idx    on public.leave_requests (leave_type_id);
create index leave_requests_pending_idx on public.leave_requests (created_at) where status = 'pending';

alter table public.leave_types enable row level security;
alter table public.public_holidays enable row level security;
alter table public.leave_requests enable row level security;
create policy leave_types_read on public.leave_types for select to authenticated using (true);
create policy leave_types_admin on public.leave_types for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy holidays_read on public.public_holidays for select to authenticated using (true);
create policy holidays_admin on public.public_holidays for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy leave_requests_read on public.leave_requests for select to authenticated
  using (learner_id = (select auth.uid()) or (select public.can_read_all()));
revoke all on public.leave_types, public.public_holidays, public.leave_requests from anon, authenticated;
grant select, insert, update, delete on public.leave_types, public.public_holidays to authenticated;
grant select on public.leave_requests to authenticated;     -- writes: RPCs only

create function public.working_days_between(a date, b date)
returns int language sql stable set search_path = 'public' as $$
  select count(*)::int from generate_series(a::timestamp, b::timestamp, interval '1 day') d
  where extract(isodow from d) < 6
    and not exists (select 1 from public.public_holidays h where h.holiday_on = d::date);
$$;

create function public.leave_used_days(p_learner uuid, p_type uuid, p_year int, p_statuses text[])
returns numeric language sql stable security definer set search_path = 'public' as $$
  select coalesce(sum(working_days), 0) from public.leave_requests
  where learner_id = p_learner and leave_type_id = p_type and status = any (p_statuses)
    and extract(year from starts_on) = p_year;
$$;
revoke execute on function public.leave_used_days(uuid, uuid, int, text[]) from public, anon, authenticated;

create function public.request_leave(p_type uuid, p_start date, p_end date, p_reason text, p_attachment_path text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_uid uuid := (select auth.uid()); v_t public.leave_types; v_wd int; v_row public.leave_requests;
begin
  if not public.is_learner() then raise exception 'Only learners can request leave' using errcode = '42501'; end if;
  select * into v_t from public.leave_types where id = p_type and is_active;
  if not found then raise exception 'Unknown leave type' using errcode = 'P0002'; end if;
  if p_end < p_start then raise exception 'End date is before start date' using errcode = '22023'; end if;
  v_wd := public.working_days_between(p_start, p_end);
  if v_wd < 1 then raise exception 'The selected dates contain no working days' using errcode = '22023'; end if;
  if v_t.requires_attachment and p_attachment_path is null then raise exception 'A supporting document is required for this leave type' using errcode = '22023'; end if;
  if p_attachment_path is not null and split_part(p_attachment_path, '/', 1) <> v_uid::text then
    raise exception 'Invalid attachment path' using errcode = '22023'; end if;
  if exists (select 1 from public.leave_requests r where r.learner_id = v_uid and r.status in ('pending','approved')
             and r.starts_on <= p_end and r.ends_on >= p_start) then
    raise exception 'You already have leave covering some of these dates' using errcode = '22023'; end if;
  if v_t.counts_against_balance and v_t.category = 'ordinary'
     and public.leave_used_days(v_uid, p_type, extract(year from p_start)::int, array['approved','pending']) + v_wd > v_t.annual_days then
    raise exception 'Not enough % leave left for this request', v_t.name using errcode = '22023'; end if;
  insert into public.leave_requests (learner_id, leave_type_id, starts_on, ends_on, working_days, reason, attachment_path)
  values (v_uid, p_type, p_start, p_end, v_wd, p_reason, p_attachment_path) returning * into v_row;
  return v_row;
end $$;

create function public.decide_leave(p_id uuid, p_decision text, p_note text default null)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_r public.leave_requests; v_t public.leave_types; v_row public.leave_requests;
begin
  if not public.is_manager() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  select * into v_r from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if v_r.status <> 'pending' then raise exception 'This request has already been decided' using errcode = '22023'; end if;
  select * into v_t from public.leave_types where id = v_r.leave_type_id;
  if p_decision = 'approved' and v_t.counts_against_balance and v_t.category = 'ordinary'
     and public.leave_used_days(v_r.learner_id, v_r.leave_type_id, extract(year from v_r.starts_on)::int, array['approved']) + v_r.working_days > v_t.annual_days then
    raise exception 'Approving this would exceed the learner''s balance' using errcode = '22023'; end if;
  update public.leave_requests set status = p_decision, decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note
   where id = p_id returning * into v_row;
  return v_row;
end $$;

create function public.cancel_leave(p_id uuid)
returns public.leave_requests language plpgsql security definer set search_path = 'public' as $$
declare v_row public.leave_requests;
begin
  update public.leave_requests set status = 'cancelled'
   where id = p_id and learner_id = (select auth.uid()) and status = 'pending' returning * into v_row;
  if not found then raise exception 'Only your own pending requests can be cancelled' using errcode = '22023'; end if;
  return v_row;
end $$;
revoke execute on function public.request_leave(uuid, date, date, text, text), public.decide_leave(uuid, text, text),
  public.cancel_leave(uuid) from public, anon;
grant  execute on function public.request_leave(uuid, date, date, text, text), public.decide_leave(uuid, text, text),
  public.cancel_leave(uuid) to authenticated;

-- balances, calculated on read; security_invoker so RLS still applies (a learner only sees themself)
create view public.leave_balances with (security_invoker = on) as
select p.id as learner_id, t.id as leave_type_id, t.name, t.category, t.annual_days,
       extract(year from current_date)::int as year,
       coalesce(sum(r.working_days) filter (where r.status = 'approved' and extract(year from r.starts_on) = extract(year from current_date)), 0) as taken_days,
       coalesce(sum(r.working_days) filter (where r.status = 'pending'  and extract(year from r.starts_on) = extract(year from current_date)), 0) as pending_days,
       t.annual_days - coalesce(sum(r.working_days) filter (where r.status = 'approved' and extract(year from r.starts_on) = extract(year from current_date)), 0) as remaining_days
from public.profiles p cross join public.leave_types t
left join public.leave_requests r on r.learner_id = p.id and r.leave_type_id = t.id
where p.role = 'learner' and t.is_active
group by p.id, t.id;
grant select on public.leave_balances to authenticated;

-- ---------- issues ----------
create table public.issues (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete restrict,
  category    text not null check (category in ('attendance','leave','facilities','training','other')),
  description text not null check (length(trim(description)) >= 10),
  status      text not null default 'open' check (status in ('open','in_progress','resolved')),
  assignee_id uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index issues_reporter_idx on public.issues (reporter_id);
create index issues_status_idx   on public.issues (status, created_at);
create table public.issue_messages (
  id         uuid primary key default gen_random_uuid(),
  issue_id   uuid not null references public.issues(id)   on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete restrict,
  body       text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index issue_messages_issue_idx on public.issue_messages (issue_id, created_at);

create function public.issues_before_update() returns trigger language plpgsql set search_path = 'public' as $$
begin
  new.updated_at := now();
  new.resolved_at := case when new.status = 'resolved' then coalesce(old.resolved_at, now()) else null end;
  return new;
end $$;
create trigger issues_before_update before update on public.issues for each row execute function public.issues_before_update();

alter table public.issues enable row level security;
alter table public.issue_messages enable row level security;
create policy issues_read on public.issues for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_manager()));
create policy issues_insert on public.issues for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open' and assignee_id is null and (select public.is_learner()));
create policy issues_update on public.issues for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy issue_msgs_read on public.issue_messages for select to authenticated
  using (exists (select 1 from public.issues i where i.id = issue_id));   -- inherits issues RLS
create policy issue_msgs_insert on public.issue_messages for insert to authenticated
  with check (author_id = (select auth.uid()) and exists (select 1 from public.issues i where i.id = issue_id));
revoke all on public.issues, public.issue_messages from anon, authenticated;
grant select, insert on public.issues, public.issue_messages to authenticated;
grant update (status, assignee_id) on public.issues to authenticated;   -- messages are immutable
