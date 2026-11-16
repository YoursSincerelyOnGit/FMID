-- Add the code column to leave_types
alter table public.leave_types add column if not exists code text;