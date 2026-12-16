# FMID environments: `dev` and `master` (production)

Two completely separate copies of the system. Same code, different branch, different Supabase project, different look-and-feel switches.

| | **dev** (staging / beta) | **master** (production) |
|---|---|---|
| Purpose | Build, test, demo, let DEDAT reviewers play | Real learners, real attendance, DEDAT submissions |
| Git branch | `dev` | `master` (protected, only changed by pull request from `dev`) |
| Supabase project | `FMID-dev` | `FMID-prod` |
| Data | Demo users + demo cohort. Disposable. | Real personal information (POPIA). Never copied elsewhere |
| App build | `npm run build:dev` (mode `dev`) | `npm run build` (mode `production`) |
| Beta Guide page + feedback form (`/beta`) | **Yes** | **No** (the page is not even in the bundle) |
| Amber "DEV environment" strip | Yes | No |
| Demo-account hints on the login page | Yes | No |
| Technical sign-in error details on login | Yes | No (friendly message only) |
| Browser tab title | `FMID Digital Register (DEV)` | `FMID Digital Register` |
| Demo-user script | allowed | **refuses to run** (`scripts/create-demo-users.mjs`) |
| Database push | no confirmation | must be on `master`, clean git tree, and type `push production` |

## How the switch works (so you or an AI can change it)
- `apps/web/vite.config.ts` sets `VITE_APP_ENV` from the **build mode**: mode `dev` -> `dev`, everything else -> `production`. A forgotten `.env` value therefore cannot mix the two up.
- `apps/web/src/lib/env.ts` is the single place that reads it and exposes `features.betaGuide`, `features.envBanner`, `features.demoLoginHint`, `features.rawAuthErrors`. **Components read `features.*`, never the env var directly.**
- `apps/web/src/routes.ts` only contains the `/beta` route when `import.meta.env.VITE_APP_ENV === 'dev'` (written as an inline comparison so the bundler deletes the page from production builds). CI fails if the production bundle still contains the Beta Guide text.
- To add another dev-only feature: add a flag in `env.ts`, use it in the component, and (for a whole page) add the route the same way `/beta` is added.

## One-time setup
1. **Create two Supabase projects**: `FMID-dev` and `FMID-prod` (Dashboard > New project). Use a strong database password for each and store them in your password manager.
2. Put both **project refs** (Dashboard > Project Settings > General > Reference ID) into `supabase/environments.json`.
3. **Git branches**: `git checkout -b dev && git push -u origin dev`; keep `master` as the production branch. On GitHub: Settings > Branches > protect `master` (require pull request + the `ci` check, no direct pushes).
4. **Create a local env file per environment** (both git-ignored):
   - `apps/web/.env.dev.local` from `.env.dev.example` (dev project URL + anon key)
   - for production, set the same three variables in your host's dashboard (see "Hosting") or in `apps/web/.env.production.local` for a manual build.
5. **Per project, once** (Dashboard / CLI):
   - Authentication: disable sign-ups, enable email confirmations, minimum password length 10, Site URL = that environment's URL, add `<url>/auth/callback` to Redirect URLs.
   - `supabase secrets set SITE_URL=<that environment's app URL> --project-ref <ref>`
   - Strongly recommended: configure a **custom SMTP provider** (Authentication > SMTP). The built-in sender allows only a few emails per hour, which breaks invitations and bulk uploads.
6. **Push the database and the Edge Function** (see below), then bootstrap the first admin on each project (the only manual SQL):
   `update public.profiles set role = 'admin' where email = 'you@example.com';`
7. **dev only**: `node scripts/create-demo-users.mjs` to create the demo accounts.

## Day-to-day workflow
```
feature work  ->  branch off dev  ->  pull request into dev  ->  test on the DEV site
dev is happy  ->  pull request dev -> master  ->  CI passes  ->  merge  ->  deploy production
```
- **Database changes** are always a new file in `supabase/migrations/` (never edit one that has been pushed, never use the SQL editor). Test locally with `supabase db reset` + the files in `supabase/tests/`, push to dev, check the dev site, and only then to production.
- **Push to dev**:        `node scripts/db-push.mjs dev --functions`      (run from the `dev` branch)
- **Push to production**: `node scripts/db-push.mjs production --functions` (run from `master`, after merging)
  The script links the CLI to the right project, shows the pending migrations (dry run), and for production asks you to type `push production`.
- **Run the app** against dev: `cd apps/web && npm run dev` (mode `dev`).
- **Build**: `npm run build:dev` or `npm run build`. `npm run preview` / `preview:dev` serves the last build locally.

## Hosting (any static host: Vercel, Netlify, Cloudflare Pages, Azure Static Web Apps ...)
Create **two sites** from the same repository:
| Site | Production branch | Build command | Output | Environment variables |
|---|---|---|---|---|
| FMID dev | `dev` | `npm run build:dev` | `apps/web/dist` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` of the **dev** project |
| FMID | `master` | `npm run build` | `apps/web/dist` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` of the **prod** project, optional `VITE_APP_VERSION` |
Root/working directory for both: `apps/web`. Add a rewrite of all paths to `/index.html` (single-page app). Only ever put the **anon** key in the hosting variables, never the service-role key.

For address lookup in Locations, set `VITE_GEOCODER_URL` to your approved Nominatim-compatible search endpoint. The endpoint must allow browser requests from the app's origin and return `jsonv2` results containing `display_name`, `lat` and `lon`. Configure any provider API credentials on your server or proxy. The app sends the venue address only when a user selects **Find on map**. Staff can also choose a point directly on the map.

To display the approved FMID logo on the sign-in page, place the supplied file in `apps/web/public/brand` and set `VITE_FMID_LOGO_URL` to its public path, such as `/brand/fmid-logo.svg`.

## Promotion checklist (dev -> master)
- [ ] Everything works on the DEV site, including the role you changed (learner, facilitator, manager, admin, DEDAT).
- [ ] New migrations were applied on dev with no errors and `supabase/tests/*.sql` read correctly.
- [ ] `ci` is green on the pull request (types, both builds, no beta code in production bundle).
- [ ] Merge to `master`, then `node scripts/db-push.mjs production --functions`, then let the host deploy.
- [ ] Smoke test on production with a real admin account: sign in, open Register, nothing says "DEV" or "Beta".
- [ ] Update `docs/` if behaviour changed.

## Rules
- Never run seeds, demo users or tests against production. Never copy production data into dev (personal information).
- Never commit `.env*.local`, service-role keys or database passwords.
- Rolling back: write a **new** migration that reverses the change (never edit history). For the app, redeploy the previous commit on the host.
