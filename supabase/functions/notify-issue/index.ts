// Edge Function: notify-issue
// Why: when a learner logs an issue, every active manager gets an email (implementation plan, phase 4).
// How it is triggered: a Supabase Database Webhook on INSERT into public.issues (set up once per project, see
// docs/GUIDE_ADDENDUM.md section 10). The webhook proves itself with the shared header `x-webhook-secret`.
// Email provider: Resend (https://resend.com). Without RESEND_API_KEY the function logs and does nothing, so it is safe to deploy first.
//
// Secrets (per project):  supabase secrets set WEBHOOK_SECRET=... RESEND_API_KEY=... MAIL_FROM="FMID Register <no-reply@yourdomain>" SITE_URL=https://your-app
import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Constant-time string compare, so the secret cannot be guessed from response timing. */
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const secret = Deno.env.get('WEBHOOK_SECRET');
  if (!secret || !same(req.headers.get('x-webhook-secret') ?? '', secret)) return json(401, { error: 'Unauthorized' });

  const payload = await req.json().catch(() => null) as { type?: string; table?: string; record?: Record<string, string> } | null;
  const issue = payload?.record;
  if (payload?.type !== 'INSERT' || payload?.table !== 'issues' || !issue?.id) return json(200, { skipped: 'not a new issue' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: reporter } = await admin.from('profiles').select('full_name, email').eq('id', issue.reporter_id).maybeSingle();
  let { data: people } = await admin.from('profiles').select('email').eq('role', 'manager').eq('is_active', true);
  if (!people?.length) ({ data: people } = await admin.from('profiles').select('email').eq('role', 'admin').eq('is_active', true));   // no manager yet: tell the admins
  const to = (people ?? []).map((p) => p.email).filter(Boolean) as string[];
  if (!to.length) return json(200, { sent: false, reason: 'no manager has an email address' });

  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) { console.warn('notify-issue: RESEND_API_KEY is not set, no email sent'); return json(200, { sent: false, reason: 'email provider not configured' }); }

  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
  const who = reporter?.full_name ?? 'A learner';
  const text = [
    `${who} logged a new issue (${issue.category}).`, '',
    String(issue.description ?? '').slice(0, 1500), '',
    site ? `Open the issues inbox: ${site}/manager/issues` : 'Open the issues inbox in the FMID Digital Register.',
  ].join('\n');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('MAIL_FROM') ?? 'FMID Register <onboarding@resend.dev>', to, subject: `New issue (${issue.category}) from ${who}`, text }),
  });
  if (!res.ok) { console.error('notify-issue: email provider refused', res.status, await res.text()); return json(502, { sent: false }); }
  return json(200, { sent: true, recipients: to.length });
});
