/**
 * Our own SQL functions raise readable messages (e.g. "You are 412 m from the site",
 * "This period has been signed off and is locked"). Those are shown as written.
 * Raw Postgres / RLS errors are replaced with a generic message so schema details never leak.
 */
const PASS_THROUGH = new Set(['22023', 'P0002', '42501', '23505', 'P0001']);
const INTERNAL = /row-level security|permission denied|violates|duplicate key|does not exist|syntax error|column|relation/i;

export function friendlyDbError(err: unknown): string {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return 'Something went wrong. Please try again.';
  if (e.code === '23503') return 'That record is still in use by other records (sessions, attendance or placements), so it cannot be deleted. For a location, untick Active to retire it instead.';
  if (e.message && e.code && PASS_THROUGH.has(e.code) && !INTERNAL.test(e.message)) return e.message;
  if (e.code === '42501') return 'You do not have permission to do that.';
  if (e.code === '23505') return 'That already exists.';
  if (e.code === '23514') return 'That value is not allowed.';
  console.error('Database error:', err);
  return 'Something went wrong. Please try again.';
}

/**
 * The invite-user Edge Function answers with plain messages. "SITE_URL secret is not set" is a one-off server setup step,
 * not something the person inviting can fix in the app, so say exactly what to ask for.
 */
export function inviteErrorHelp(msg: string): string {
  if (/SITE_URL/i.test(msg)) return 'Invitations are not set up on this server yet: the SITE_URL secret is missing. Ask whoever manages Supabase to run  supabase secrets set SITE_URL=https://<the app address> --project-ref <ref>  and to add https://<the app address>/auth/callback under Authentication → URL Configuration → Redirect URLs (see docs/ENVIRONMENTS.md). No code change is needed.';
  if (/rate limit/i.test(msg)) return 'Supabase\'s built-in email sender allows only a few emails per hour. Use Bulk upload in "silent" mode (people then use Forgot password), or set up your own SMTP under Authentication → SMTP settings.';
  return msg;
}
