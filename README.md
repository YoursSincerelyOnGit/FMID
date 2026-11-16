# FMID Digital Register (rebuilt)

React + Vite + TypeScript (strict) + Supabase. Geofenced attendance, facilitator + manager sign-off with locking,
leave with automatic balances, issues, and DEDAT register export.

```
supabase/migrations   history kept (01-04, already on your remote) + reset + new schema + fixes + restore
supabase/functions    invite-user (Edge Function: only way to create users)
supabase/tests        role-based SQL smoke tests
apps/web              the React app (22 pages)
```

## Why the previous build failed (root causes)
| Symptom | Cause in the old code |
|---|---|
| "column cohort_id does not exist" on Today / Roster | `profiles` never got a `cohort_id` (migration 02 never added it) |
| Roster "Start live session" failed | `sessions.is_live` column did not exist |
| Check-in button always errored | `mark_attendance` function was never created |
| Anyone with the public key could read/write everything | **No row level security anywhere** (no `enable row level security`, no policies, default grants left on) |
| Locking only half worked | trigger ignored DELETE, used UTC `::date` (wrong day near midnight SAST), and `signoffs` could be written by anyone |
| Roster showed "Not marked" for everyone | attendance join returned an object but code read `[0]` |
| No automation | no pg_cron jobs: sessions never opened/closed, absentees never recorded |
| Leave/issues pages impossible | no balance logic, no working-day maths, no RPCs |

## Deploying to your existing Supabase project
The remote already has old migrations 01-04 applied. They are left untouched (history must match).
`20261115090000_reset_failed_schema.sql` drops the broken tables, **keeping users and roles** (backed up and restored by `…100020`).
**Sessions, attendance, leave, issues, locations and cohorts created in the failed build are discarded.**

1. Install the Supabase CLI, then `supabase login` and `supabase link --project-ref <your-ref>`.
2. Try it locally first (needs Docker): `supabase start && supabase db reset` then run both files in `supabase/tests/`.
3. `supabase db push` (staging first, then production).
4. Bootstrap the first admin once (the only manual SQL): `update public.profiles set role='admin' where email='you@example.com';`
5. Edge Function: `supabase functions deploy invite-user` and `supabase secrets set SITE_URL=https://your-app-url`.
6. Hosted Auth settings (Dashboard > Authentication; config.toml only applies locally): disable sign-ups, enable email confirmations, minimum password length 10, add `<site>/auth/callback` to Redirect URLs.
7. `cd apps/web && cp .env.example .env.local` (fill URL + anon key), `npm install`, `npm run dev`.
8. In the app as admin: Leave Settings (check entitlements with the PM), Cohorts, Locations (real coordinates), Users (invite), assign learners to a cohort.

## Change log
### New migrations (database)
- `20261115090000_reset_failed_schema.sql` – backs up profiles, drops the failed tables/functions/enum, removes the old auth trigger.
- `…100001-100008` – the FMID schema: profiles + role helpers, cohorts/locations/facilitators, sessions, attendance (+append-only audit, snapshot of the site at check-in), leave + issues, storage buckets and policies, cron, sign-offs with locking.
- `…100009_fixes_after_review.sql`
  - `profiles.joined_on / exit_on`: late joiners and dropouts no longer get fake absences (`fill_session_attendance`, `admin_update_profile`).
  - `sessions.closed_at`; cron no longer reopens a session a facilitator closed; `set_session_window()` RPC; clients can no longer edit `is_active/is_live/closed_at` directly (column-level grants).
  - Sessions with attendance cannot be deleted (FK `restrict`), and deletes in a signed period are blocked.
  - `mark_attendance`: blocks check-in during approved leave and on evidence sessions. New `submit_evidence()` so learners upload their own proof.
  - `decide_leave`: approving leave now turns already-recorded `absent` rows into `on_leave` (unsigned periods only).
  - Leave privacy: DEDAT no longer reads leave reasons/documents; new `leave_register` and `leave_balances` views expose only what reporting needs. `leave_types.code` added for register codes (L, SL, ML).
  - DEDAT can open evidence files. `register_rows()` returns the whole register in one call. `accept_consent()` (POPIA). `beta_feedback` table.
- `…100020_restore_profiles.sql` – every auth user gets a profile again with their old role.

### New / changed server code
- `supabase/functions/invite-user/index.ts` – admin-only user creation (service-role key never in the browser).
- `supabase/config.toml` – sign-ups off, 10-char passwords, email confirmations, correct Vite port (5173), invite-user function.
- `supabase/seed.sql` – local demo data (placeholders flagged).

### Web app (`apps/web`) – all pages
- Shared: Login (+ forgot password), AuthCallback, SetPassword, Unauthorized, consent gate, role-gated routes driven by one `routes.ts`.
- Learner: Today (activity colours, check-in, evidence upload, next 14 days), My Attendance, My Leave (balances, request, cancel), Report an Issue (+ thread, optional WhatsApp click-to-chat).
- Facilitator: Today's Sessions (live counts, drop-in session), Schedule (single or bulk, skips weekends/holidays, ONE database call), Session Roster (open/close, correct/mark with reason or evidence, verify & sign off).
- Manager: Dashboard, Sign-off (period, per-session verification, lock; admin can reopen with reason), Leave Approvals, Issues inbox.
- Register & reports: Cohort Register grid, Learner History (audit trail), Reports (CSV, print/PDF, DRAFT watermark when unsigned, sign-off block, leave report).
- Admin: Users, Cohorts (+ facilitators), Locations (map picker from the old build), WIL Placements, Leave Settings (+ public holidays). Beta Guide with feedback.
- Old files replaced: the 1-file-per-page `style={{}}` pages, direct table writes for sessions/attendance, `any` types, local-time day boundaries (now fixed SAST).
- Removed: `.env.local`, `.vs/`, unused assets. `.gitignore` now really ignores env files.

## Not done / next
- **Not executed here:** I had no Postgres or Supabase in my environment. SQL was reviewed line-by-line against the existing schema and the web app passes `tsc --strict` (44 files), but run `db reset` + the two smoke files and read every "expect" line before trusting it. `vite build` was not run either (my copy of the dependencies was Windows-only).
- Excel: export is CSV (opens in Excel) + print-to-PDF. Add SheetJS once the real DEDAT template is available.
- Issue emails to managers: add a Database Webhook or a small Edge Function on `issues` insert.
- Hosts' (WIL supervisor) sign-off, QR/rotating code check-in: out of scope for the beta.
- Run `npm run types` once the DB exists, then replace the loose row types in `src/lib/models.ts` with generated ones.
