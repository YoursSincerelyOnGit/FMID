#!/usr/bin/env node
/**
 * FMID demo users, created through Supabase's own Auth admin API (NOT raw SQL),
 * so GoTrue writes the password hash and identity itself. Then it SIGNS IN as each
 * user and prints the exact error if anything is wrong.
 *
 * Run from the repo root (where supabase/ lives) with the local stack running:
 *     node scripts/create-demo-users.mjs              # create or update the 6 demo users
 *     node scripts/create-demo-users.mjs --recreate   # delete any existing demo users first (use after a failed SQL attempt)
 * Optional env: DEMO_PASSWORD, SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY
 * Needs Node 18+. STAGING/LOCAL ONLY. Never run against production.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const RECREATE = process.argv.includes('--recreate');
const PASSWORD = process.env.DEMO_PASSWORD ?? 'FmidDemo#2026';
const COHORT = 'FMID Cyber Security 2026 (Demo)';
const USERS = [
  ['learner@fmid-demo.com', 'Demo Learner', 'learner'],
  ['learner2@fmid-demo.com', 'Demo Learner Two', 'learner'],
  ['facilitator@fmid-demo.com', 'Demo Facilitator', 'facilitator'],
  ['manager@fmid-demo.com', 'Demo Manager', 'manager'],
  ['admin@fmid-demo.com', 'Demo Admin', 'admin'],
  ['dedat@fmid-demo.com', 'Demo DEDAT Reviewer', 'dedat'],
];

// ---------- where is the local stack? ----------
const parseEnv = (text) => Object.fromEntries(
  text.split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
let status = {};
try { status = parseEnv(execSync('supabase status -o env', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch { /* CLI not available or stack not running */ }
const webEnvPath = 'apps/web/.env.local';
const web = existsSync(webEnvPath) ? parseEnv(readFileSync(webEnvPath, 'utf8')) : {};

const BASE = (process.env.SUPABASE_URL ?? status.API_URL ?? web.VITE_SUPABASE_URL ?? '').replace(/\/$/, '');
const SERVICE = process.env.SUPABASE_SERVICE_KEY ?? status.SERVICE_ROLE_KEY ?? status.SECRET_KEY;
const ANON = process.env.SUPABASE_ANON_KEY ?? web.VITE_SUPABASE_ANON_KEY ?? status.ANON_KEY ?? status.PUBLISHABLE_KEY;
if (!BASE || !SERVICE || !ANON) {
  console.error('Could not find the API URL / keys. Start the stack (supabase start) and run this from the repo root,\n' +
    'or set SUPABASE_URL, SUPABASE_SERVICE_KEY and SUPABASE_ANON_KEY (copy them from `supabase status`).');
  process.exit(2);
}
// SAFETY: never create demo accounts on the production project (ref is read from supabase/environments.json)
try {
  const prodRef = JSON.parse(readFileSync(new URL('../supabase/environments.json', import.meta.url), 'utf8')).production?.projectRef;
  if (prodRef && !prodRef.startsWith('REPLACE_') && BASE.includes(prodRef)) {
    console.error('REFUSING: this API URL is the PRODUCTION project. Demo users are for local/dev only.'); process.exit(3);
  }
} catch { /* environments.json missing: nothing to compare against */ }
console.log(`API: ${BASE}`);
if (web.VITE_SUPABASE_URL && BASE !== web.VITE_SUPABASE_URL.replace(/\/$/, '')) {
  console.warn(`!! WARNING: apps/web/.env.local points at ${web.VITE_SUPABASE_URL} but this script is talking to ${BASE}.\n` +
    '   The app and your database are on DIFFERENT stacks. Fix .env.local (URL + anon key) before anything else.');
}

// ---------- tiny HTTP helper ----------
const keyHeaders = (key) => ({ apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) });
async function call(method, path, { key = SERVICE, body, headers = {}, bearer } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...keyHeaders(key), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ok: res.ok, status: res.status, json };
}
const fail = (what, r) => { throw new Error(`${what} -> HTTP ${r.status} ${typeof r.json === 'string' ? r.json : JSON.stringify(r.json)}`); };

// fail with a clear message if nothing is listening
try { await fetch(BASE + '/auth/v1/health', { headers: keyHeaders(ANON) }); }
catch { console.error(`Cannot reach ${BASE}. Is the stack running (supabase start) and is the port right?`); process.exit(2); }

// ---------- 1. cohort ----------
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
const nextYear = new Date(Date.now() + 365 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
let r = await call('POST', '/rest/v1/cohorts?on_conflict=name', {
  body: { name: COHORT, starts_on: today, ends_on: nextYear },
  headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
});
if (!r.ok) fail('Creating the demo cohort', r);
const cohortId = r.json[0].id;

// ---------- 2. users ----------
r = await call('GET', '/auth/v1/admin/users?per_page=1000');
if (!r.ok) fail('Listing users (is the service key right?)', r);
const existing = (r.json.users ?? r.json ?? []);
const results = [];

for (const [email, fullName, role] of USERS) {
  const out = { email, role, steps: [] };
  results.push(out);
  try {
    let user = existing.find((u) => (u.email ?? '').toLowerCase() === email);
    if (user && RECREATE) {
      r = await call('DELETE', `/auth/v1/admin/users/${user.id}`, { body: { should_soft_delete: false } });
      if (!r.ok) fail('Deleting the old user (it may have attendance/leave records; delete those or skip --recreate)', r);
      out.steps.push('deleted old'); user = null;
    }
    if (!user) {
      r = await call('POST', '/auth/v1/admin/users', { body: { email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: fullName } } });
      if (!r.ok) fail('Creating the auth user', r);
      user = r.json; out.steps.push('created');
    } else {
      r = await call('PUT', `/auth/v1/admin/users/${user.id}`, { body: { email, password: PASSWORD, email_confirm: true, ban_duration: 'none', user_metadata: { full_name: fullName } } });
      if (!r.ok) fail('Updating the existing auth user', r);
      out.steps.push('updated (email lower-cased, password reset, confirmed)');
    }
    out.id = user.id;

    // profile: role, cohort, dates, POPIA consent (the signup trigger already created the row)
    const profile = {
      email, full_name: fullName, role, is_active: true, deactivated_at: null,
      cohort_id: role === 'learner' ? cohortId : null, joined_on: role === 'learner' ? today : null,
      consented_at: new Date().toISOString(),
    };
    r = await call('PATCH', `/rest/v1/profiles?id=eq.${user.id}`, { body: profile, headers: { Prefer: 'return=representation' } });
    if (!r.ok) fail('Setting the profile (if this says a column does not exist, apply the catch-up migration)', r);
    if (Array.isArray(r.json) && r.json.length === 0) {
      r = await call('POST', '/rest/v1/profiles', { body: { id: user.id, ...profile }, headers: { Prefer: 'return=minimal' } });
      if (!r.ok) fail('Inserting the profile', r);
    }
    out.steps.push('profile set');

    if (role === 'facilitator') {
      r = await call('POST', '/rest/v1/cohort_facilitators?on_conflict=cohort_id,facilitator_id', {
        body: { cohort_id: cohortId, facilitator_id: user.id }, headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' } });
      if (!r.ok) fail('Linking the facilitator to the cohort', r);
      out.steps.push('linked to cohort');
    }

    // ---------- 3. prove it: sign in exactly like the React app does ----------
    r = await call('POST', '/auth/v1/token?grant_type=password', { key: ANON, body: { email, password: PASSWORD } });
    if (!r.ok) { out.login = `FAIL  HTTP ${r.status} ${JSON.stringify(r.json)}`; continue; }
    const token = r.json.access_token;
    r = await call('GET', `/rest/v1/profiles?select=role,consented_at,cohort_id&id=eq.${user.id}`, { key: ANON, bearer: token });
    if (!r.ok) out.login = `SIGN-IN OK, but reading the profile failed: HTTP ${r.status} ${JSON.stringify(r.json)}`;
    else if (!r.json?.length) out.login = 'SIGN-IN OK, but the profile row is invisible (RLS) or missing';
    else out.login = `OK  (role=${r.json[0].role})`;
  } catch (e) { out.login = `ERROR ${e.message}`; }
}

console.log(`\nPassword for all demo users: ${PASSWORD}\nCohort: ${COHORT}\n`);
for (const o of results) console.log(`${o.email.padEnd(28)} ${o.role.padEnd(12)} ${o.login ?? '(not tested)'}\n    ${o.steps.join(' > ')}`);
const bad = results.filter((o) => !String(o.login).startsWith('OK'));
if (bad.length) { console.error(`\n${bad.length} user(s) cannot sign in. Read the messages above.`); process.exit(1); }
console.log('\nAll demo users can sign in and read their own profile.');
