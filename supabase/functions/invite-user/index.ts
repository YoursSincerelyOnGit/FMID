// Edge Function: invite-user
// Why: creating an auth user needs the service-role key, which must NEVER reach the browser.
// Only an active ADMIN (checked against the database, not the client) may call this.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ROLES = ['learner', 'facilitator', 'manager', 'admin', 'dedat'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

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
  const { data: me } = await admin.from('profiles').select('role, is_active').eq('id', user.id).maybeSingle();
  if (!me?.is_active || me.role !== 'admin') return json(403, { error: 'Only admins can invite users' });

  // 3) validate input
  let body: { email?: string; full_name?: string; role?: string; cohort_id?: string | null };
  try { body = await req.json(); } catch { return json(400, { error: 'Invalid request' }); }
  const email = (body.email ?? '').trim().toLowerCase();
  const fullName = (body.full_name ?? '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: 'Enter a valid email address' });
  if (!fullName) return json(400, { error: 'Enter the full name' });
  if (!ROLES.includes(body.role ?? '')) return json(400, { error: 'Unknown role' });

  // 4) invite (the handle_new_user trigger creates the profile as "learner")
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName }, redirectTo: `${siteUrl}/auth/callback`,
  });
  if (error || !data.user) return json(400, { error: error?.message ?? 'Could not invite this user' });

  // 5) set the real role / cohort
  const patch: Record<string, unknown> = { role: body.role, full_name: fullName };
  if (body.role === 'learner' && body.cohort_id) {
    patch.cohort_id = body.cohort_id;
    patch.joined_on = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10); // today in SAST
  }
  const { error: upErr } = await admin.from('profiles').update(patch).eq('id', data.user.id);
  if (upErr) return json(500, { error: 'Invited, but could not set the role. Fix it on the Users page.' });
  return json(200, { ok: true, user_id: data.user.id });
});
