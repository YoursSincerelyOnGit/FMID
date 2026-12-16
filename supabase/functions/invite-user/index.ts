// Edge Function: invite-user
// Why: creating an auth user needs the service-role key, which must NEVER reach the browser.
// Only an active ADMIN (checked against the database, not the client) may call this.
//
// Two request shapes:
//   1) single:  { email, full_name, role, cohort_id? }                       -> { ok, user_id }
//   2) bulk:    { users: [{ email, full_name, cohort_id? }, ...],            -> { ok, results: [{ email, status, message? }] }
//                cohort_id?: default cohort for rows without one,
//                mode?: 'invite' (email each learner, default) | 'silent' (create confirmed accounts, no email) }
//      Bulk always creates LEARNERS (max 50 rows per call; the web app sends chunks).
//      'silent' exists because Supabase's built-in email sender is heavily rate-limited: learners then press
//      "Forgot password" on the login page to set their own password.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const ROLES = ['learner', 'facilitator', 'manager', 'admin', 'dedat'];
const MAX_BULK = 50;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const todaySast = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10); // SAST = UTC+2, no DST
const randomPassword = () => {
  const b = new Uint8Array(24); crypto.getRandomValues(b);
  return Array.from(b, (x) => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%'[x % 58]).join('');
};

type NewUser = { email?: string; full_name?: string; cohort_id?: string | null };
type Outcome = { email: string; status: 'created' | 'skipped' | 'failed'; message?: string; user_id?: string };

/** Create one account (invite email or silent), then set role / cohort. Never throws: returns an Outcome. */
async function createOne(admin: SupabaseClient, siteUrl: string, mode: 'invite' | 'silent', role: string,
                         u: NewUser, validCohorts: Set<string>): Promise<Outcome> {
  const email = (u.email ?? '').trim().toLowerCase();
  const fullName = (u.full_name ?? '').trim();
  if (!EMAIL_RE.test(email)) return { email, status: 'failed', message: 'Not a valid email address' };
  if (!fullName) return { email, status: 'failed', message: 'Missing full name' };
  if (u.cohort_id && !validCohorts.has(u.cohort_id)) return { email, status: 'failed', message: 'Unknown cohort' };

  const res = mode === 'invite'
    ? await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo: `${siteUrl}/auth/callback` })
    : await admin.auth.admin.createUser({ email, password: randomPassword(), email_confirm: true, user_metadata: { full_name: fullName } });
  if (res.error || !res.data.user) {
    const msg = res.error?.message ?? 'Could not create this user';
    const exists = /already|registered|exists/i.test(msg) || (res.error as { code?: string } | null)?.code === 'email_exists';
    return { email, status: exists ? 'skipped' : 'failed', message: exists ? 'Already has an account' : msg };
  }
  // the handle_new_user trigger created the profile as "learner": set the real role / cohort
  const patch: Record<string, unknown> = { role, full_name: fullName };
  if (role === 'learner' && u.cohort_id) { patch.cohort_id = u.cohort_id; patch.joined_on = todaySast(); }
  const { error } = await admin.from('profiles').update(patch).eq('id', res.data.user.id);
  if (error) return { email, status: 'failed', message: 'Account created, but the role/cohort could not be set. Fix it on the Users page.', user_id: res.data.user.id };
  return { email, status: 'created', user_id: res.data.user.id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const siteUrl = Deno.env.get('SITE_URL');
  if (!siteUrl) return json(500, { error: 'SITE_URL secret is not set on the function.' });

  // 1) who is calling?
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json(401, { error: 'Not signed in' });

  // 2) are they an active admin? (service client reads the real role from the database)
  const admin = createClient(url, service);
  const { data: me, error: profileError } = await admin.from('profiles').select('role, is_active').eq('id', user.id).maybeSingle();
  if (profileError) {
    console.error('Could not verify invitation permissions', { code: profileError.code });
    return json(500, { error: 'Could not verify invitation permissions. Check the invite-user function logs.' });
  }
  if (!me?.is_active || me.role !== 'admin') return json(403, { error: 'Only admins can invite users' });

  let body: { email?: string; full_name?: string; role?: string; cohort_id?: string | null;
              users?: NewUser[]; mode?: string };
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid request' }); }

  const { data: cohortRows } = await admin.from('cohorts').select('id');
  const validCohorts = new Set<string>((cohortRows ?? []).map((c: { id: string }) => c.id));

  // ---- bulk ----
  if (Array.isArray(body.users)) {
    if (body.users.length === 0) return json(400, { error: 'No users in the request' });
    if (body.users.length > MAX_BULK) return json(400, { error: `At most ${MAX_BULK} users per request` });
    const mode = body.mode === 'silent' ? 'silent' : 'invite';
    const results: Outcome[] = [];
    for (const u of body.users) {   // sequential on purpose: gentle on the auth API and on email rate limits
      results.push(await createOne(admin, siteUrl, mode, 'learner', { ...u, cohort_id: u.cohort_id || body.cohort_id || null }, validCohorts));
    }
    return json(200, { ok: true, results });
  }

  // ---- single (unchanged contract) ----
  if (!ROLES.includes(body.role ?? '')) return json(400, { error: 'Unknown role' });
  const out = await createOne(admin, siteUrl, 'invite', body.role!, { email: body.email, full_name: body.full_name, cohort_id: body.cohort_id }, validCohorts);
  if (out.status === 'created') return json(200, { ok: true, user_id: out.user_id });
  return json(out.status === 'skipped' ? 409 : 400, { error: out.message ?? 'Could not invite this user' });
});
