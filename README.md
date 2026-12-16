# FMID Digital Register

React + Vite + TypeScript (strict) + Supabase. Geofenced attendance, exception-based facilitator verification, manager period sign-off with locking, leave with automatic balances, issues, and DEDAT register export.

```
apps/web                 the React app
supabase/migrations      the schema (order matters; never edit a pushed file)
supabase/functions       invite-user (Edge Function: single + bulk learner creation)
supabase/tests           role-based SQL smoke tests (read every "expect" line)
supabase/environments.json   project refs for dev / production
scripts/                 create-demo-users.mjs (dev/local only), db-push.mjs (guarded deploy)
docs/                    ENVIRONMENTS.md, GUIDE_ADDENDUM.md  (+ FMID_SYSTEM_GUIDE.md.pdf, the main guide)
```

## Read this first
- **What the system is and how it works:** `FMID_SYSTEM_GUIDE.md.pdf`, then `docs/GUIDE_ADDENDUM.md` (everything changed since). Paste both into an AI chat before asking it to change code.
- **Two environments (dev and master):** `docs/ENVIRONMENTS.md`.

## Run the team test app on Windows

1. Install Node.js 24 with npm and get a copy of this repository.
2. Ask your team lead for a test account and the shared testing project's `.env.dev.local` file. Put the file in `apps/web`. To prepare it for the team, the lead can copy `apps/web/.env.dev.example` and fill in the testing project's URL and publishable key. An existing `apps/web/.env.local` also works. The dev-specific file takes priority.
3. Double-click **Start FMID.cmd** in the repository root. On the first run it installs dependencies. It then opens the app in your browser. Sign in with your test account and keep the command window open while testing. Press Ctrl+C there to stop.

This setup uses the team's hosted Supabase project. Each tester runs the web app on their own computer.

## DEDAT Finance beta

Apply the register verification and leave calendar migrations to the test project before running this build. The [beta review guide](docs/BETA_REVIEW.md) covers staging setup, sample data, review steps and outstanding approval decisions.

## Quick start with a local Supabase database
1. Docker + Supabase CLI. `supabase start`, then `supabase db reset` (applies every migration + `seed.sql`).
2. `cd apps/web && cp .env.dev.example .env.dev.local`, fill in the URL + anon key printed by `supabase status`, `npm install`, `npm run dev`.
3. Demo accounts (dev/local only): from the repo root `node scripts/create-demo-users.mjs` (password is printed by the script). Accounts: learner, learner2, facilitator, manager, admin, dedat `@fmid-demo.com`.
4. Run `supabase/tests/register_beta.sql` against the local database for the Finance workflow. The older diagnostic scripts in `supabase/tests/` share fixture IDs and should use a separate disposable database without running `seed.sql` first.
5. After any schema change: `npm run types` (in `apps/web`).

## Scripts (`apps/web`)
| Command | Does |
|---|---|
| `npm run dev` | dev server in **dev** mode (Beta Guide, DEV strip) |
| `npm run build:dev` | build for the **dev** site |
| `npm run build` | build for **production** (clean: no beta UI) |
| `npm run lint`, `npm run types` | oxlint, regenerate Supabase types |

## What changed in this update (2026-11-17)
1. **Admin can delete locations**; **facilitators can add locations** (and edit their own; radius max 500 m). Route is now `/locations`.
2. **Facilitators only review exceptions.** GPS check-ins, system absences/leave and facilitator-made marks are verified automatically; only learner-submitted evidence waits for approval. One trigger (`attendance_auto_verify`) holds the rule.
3. **Approve everything at once:** "Approve all finished sessions" on Today's Sessions (`verify_sessions`) and "Approve all N pending" on a roster.
4. **Optional session length:** "No fixed end time" when scheduling; live sessions can omit minutes. The facilitator presses **End session**. A forgotten session closes itself at midnight.
5. **Bulk upload of learners (admin):** CSV `full_name,email[,cohort]`, preview + validation, invite emails or silent creation, per-row results.
6. **Environments:** `dev` (Beta Guide, DEV strip, demo hints) and `master` (clean and professional), separate Supabase projects, guarded deploy script, CI.
7. **Polish:** new design system, brand header, footer, sign-in page; dead files removed.
Full detail and file-by-file map: `docs/GUIDE_ADDENDUM.md`.

## What changed in the 2026-11-19 update
1. **Facilitators can add and remove their own locations.**
2. **Off-site claim:** a learner outside the venue (or with failing GPS) can mark themselves present with a reason and optional files/photos; the facilitator approves it.
3. **Facilitators can edit a session** (e.g. change the location) until it starts. Sessions close themselves at their end time.
4. **Approve buttons only appear when something needs approving.** Check-ins at the venue need no approval.
5. **Sign-off locks only past days** (up to today), so upcoming sessions can still be scheduled.
6. **Excel (.xlsx) export** and **email to managers for new issues** (Edge Function `notify-issue`).
Details and setup: `docs/GUIDE_ADDENDUM.md` sections 10 to 12. New migration: `20261119100000_facilitator_controls.sql`.

## Not done / next
- The new migration, Edge Function and production build tree-shaking were not run where this update was authored (type-check and CSV parser were). Follow the verification list at the end of `docs/GUIDE_ADDENDUM.md`.
- QR / rotating-code check-in, host-supervisor sign-off (both optional in the plan).
- Open decisions: late cut-off (15 min placeholder), leave entitlements/accrual, who approves leave, the DEDAT template, POPIA retention period.
