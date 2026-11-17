# FMID System Guide: addendum (2026-11-17)

Read this **together with** `FMID_SYSTEM_GUIDE.md.pdf` (the main guide). It lists what changed after that guide was written, section by section, so a person or an AI knows exactly where to look. Everything in the main guide still applies unless this addendum says otherwise.

Migration added: `supabase/migrations/20261117100000_workflow_update.sql` (and its tests `supabase/tests/rls_smoke_workflow.sql`).

## 1. Verification is now exception-based  (main guide: attendance, sign-off, section 4 and 5)
**Old behaviour:** every attendance row needed a facilitator to verify it before the manager could sign off.
**New behaviour:** a row needs a facilitator's review **only when a learner claims presence from outside the geofence with uploaded evidence** (`source = 'rpc' AND verification_method_used = 'evidence' AND status in ('present','late')`). Everything else is stamped verified the moment it is written:

| Row | Verified how |
|---|---|
| Learner GPS check-in (`mark_attendance`, geofence or placement site) | automatically (the database already measured the distance) |
| System rows: absent / on leave (`fill_session_attendance`, `decide_leave`) | automatically |
| Row the facilitator wrote (`staff_mark_attendance`) | automatically, `facilitator_verified_by` = that facilitator |
| Learner evidence (`submit_evidence`) | **pending** until the facilitator approves (or rejects by correcting the row) |

- **Where the rule lives:** ONE trigger, `attendance_auto_verify` (BEFORE INSERT OR UPDATE on `attendance`). To change who needs review, edit only that function (new migration). Do not scatter verification logic into the RPCs.
- **Approving:** `verify_session(id)` (one session, unchanged) and new `verify_sessions(uuid[])` returning `{sessions_done, sessions_skipped, records_verified}`. Both: facilitator of the cohort or admin; skip/refuse sessions not yet ended; the batch version skips (never fails on) running or signed-off sessions; both also call `fill_session_attendance` so absentees are recorded.
- **Existing data:** the migration back-filled all unlocked rows (except pending learner evidence) as verified. The audit trail (`attendance_events`) records these as `verification recorded` (previously the text was `verified by facilitator`).
- **Manager sign-off:** `sign_off_period` is unchanged (still refuses if any row in the period is unverified), but now only pending learner evidence can block it.
- **UI:** `FacilitatorToday.tsx` (banner "Approve all finished sessions" -> `verify_sessions`; per-card "N to review"), `shared/SessionRoster.tsx` ("Approve all N pending", highlighted rows, "Reject / correct"), `manager/ManagerSignoff.tsx` (a learner with no row yet is not counted as unverified). Learner pages show "Pending verification" only for evidence rows.

## 2. Optional session length  (main guide: sessions)
- New column `sessions.open_ended boolean default false`. For an open-ended session `ends_at` still exists (the table requires it) but holds a **safety cap = midnight SAST at the end of that day** (`end_of_day_cap()`), so a forgotten session still closes by itself and records absentees (cron, +5 min).
- **Create:** `create_sessions(jsonb)` accepts `open_ended: true` per row and then ignores `ends_at`. `start_live_session(...)` now has `p_minutes int default null`; null = open-ended. (The old 5-argument function was dropped and recreated.)
- **End:** `set_session_window(id, false)`. For live or open-ended sessions it moves `ends_at` to **now** (never before `starts_at + 1 min`), so the session can be approved immediately; re-opening an open-ended session restores the end-of-day cap. If the session has already ended, absentees are recorded right away.
- **Early close of a scheduled session:** cron `close_finished_sessions` now also sweeps windows closed early once their planned end has passed (idempotent), so those absentees are no longer missed.
- **Display:** `sessionWindow()` in `src/lib/time.ts` prints "08:00 – until ended" while an open-ended session is running. Use it wherever a session time range is shown.
- **UI:** `FacilitatorSchedule.tsx` checkbox "No fixed end time" (hides the end time), `FacilitatorToday.tsx` live-session length is optional, roster button reads "End session" for these sessions.
- Column grants: `open_ended` is insertable (table-level insert grant) but not updatable by clients (the update grant lists columns explicitly, see main guide rule 7).

## 3. Locations: delete, and facilitators can add  (main guide: cohorts_and_locations, section 6)
- Route moved from `/admin/locations` to **`/locations`** (old URL redirects). Roles: facilitator, manager, admin. Component still `pages/admin/AdminLocations.tsx`.
- `locations.created_by` (default `auth.uid()`, set automatically). New policies replaced `locations_manage`:
  - `locations_insert`: manager/admin, or facilitator with `created_by = auth.uid()` and `radius_meters <= 500`.
  - `locations_update`: manager/admin any; facilitator only their own (radius still <= 500).
  - `locations_delete`: manager/admin only. Foreign keys (`sessions`, `learner_placements`, `attendance` snapshots do not block) refuse deleting a location that sessions or placements use. The UI explains this and suggests unticking Active.
  - The existing trigger `locations_protect_geometry` still stops non-admins moving/resizing a location while a session is active in it.
- UI limits mirror the policies (`FACILITATOR_MAX_RADIUS = 500` in the component; change both together).

## 4. Bulk upload of learners  (main guide: section 5 Auth and user creation)
- **Edge Function `invite-user`** now has two request shapes (still admin-only, checked against `profiles`):
  1. single `{ email, full_name, role, cohort_id? }` (unchanged contract)
  2. bulk `{ users: [{email, full_name, cohort_id?}], cohort_id?, mode? }` -> `{ ok, results: [{email, status: created|skipped|failed, message?}] }`. Max 50 rows per call, always creates learners, sequential.
  - `mode: 'invite'` emails each learner; `mode: 'silent'` creates confirmed accounts with a random password and **no email** (learner then uses "Forgot password"). Supabase's built-in email sender is heavily rate-limited, so `silent` or a custom SMTP provider is needed for classes of 20+.
  - Existing email -> `skipped: Already has an account` (never overwritten). Cohort given -> `profiles.cohort_id` and `joined_on = today (SAST)` are set.
- **UI:** `components/BulkLearnerUpload.tsx` (mounted at the top of `pages/admin/AdminUsers.tsx`): CSV with `full_name,email[,cohort]` (cohort = exact cohort name), template download, validation preview (bad email, duplicate in file, unknown cohort, missing name), progress, per-row results, download of results. Parser: `src/lib/csv.ts` (handles BOM, quotes, `;` separators). Limits: 1 MB, 500 rows.
- Redeploy the function after pulling: `node scripts/db-push.mjs <env> --functions`.

## 5. Environments: dev and production  (new)
See `docs/ENVIRONMENTS.md`. In code: `src/lib/env.ts` (flags), `vite.config.ts` (mode -> environment), `routes.ts` (`/beta` only in dev), `components/Layout.tsx` (DEV strip, footer), `pages/shared/Login.tsx` (demo hint, raw errors), `scripts/db-push.mjs`, `supabase/environments.json`, `.github/workflows/ci.yml`, `.env.dev.example`, `.env.production.example`.

## 6. Look and feel
`src/index.css` was rewritten as a token-based design system (same class names: `card`, `btn`, `primary`, `good`, `danger`, `badge`, `banner`, `tablewrap`, `stack`, `grid2/3`, `row`, ...; new: `quiet`, `block`, `shell`, `envbar`, `userchip`, `authwrap`). `components/Brand.tsx` holds the logo mark. `Layout.tsx` has the sticky header, user chip and footer. Colours are CSS variables at the top of `index.css`.

## 7. Cleanup done
Deleted unused leftovers: `components/PageStub.tsx`, `lib/api/{admin,attendance,leave,models,sessions,signoffs}.ts`, `pages/{Login,AuthCallback,SetPassword,Unauthorized}.tsx` (the live versions are in `pages/shared/`). Only `lib/api/rpc.ts` is used. `supabase/config.toml`: `[auth.email] enable_signup` set to `false` (it was `true` locally).

## 8. Quick "where do I change X" additions
| I want to ... | Go to |
|---|---|
| change which attendance rows need facilitator review | function `attendance_auto_verify()` (new migration) |
| change the end-of-day cap of open-ended sessions | function `end_of_day_cap()` |
| change the facilitator radius cap | policies `locations_insert/update` AND `FACILITATOR_MAX_RADIUS` in `AdminLocations.tsx` |
| let managers (not only admins) bulk-upload learners | edge function check `me.role !== 'admin'` AND the route roles in `routes.ts` |
| add a dev-only feature | `src/lib/env.ts` flag, see `docs/ENVIRONMENTS.md` |
| change bulk upload limits | `MAX_BULK` in the edge function, `CHUNK`/500/1 MB in `BulkLearnerUpload.tsx` |

## 9. Verification status of this change
Verified here: the web app type-checks under strict TypeScript (48 source files) and the CSV parser passes 5 edge-case tests. **Not run here** (no Postgres/Supabase/browser in the authoring environment): the migration, `rls_smoke_workflow.sql`, the Edge Function, and the production build's tree-shaking. Run `supabase db reset`, the three files in `supabase/tests/`, `npm run build` and `npm run build:dev` (CI also checks the production bundle contains no Beta Guide code), then click through: schedule an open-ended session, check in as a learner, end the session, approve, bulk-upload a 3-row CSV, add a location as a facilitator, delete one as admin.
