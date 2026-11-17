#!/usr/bin/env node
/**
 * Push migrations (and optionally the Edge Function) to ONE environment, with guard rails.
 *   node scripts/db-push.mjs dev                 # link to the DEV project, show pending migrations, push
 *   node scripts/db-push.mjs production          # same for PRODUCTION: must be on branch "master", clean tree, typed confirmation
 *   node scripts/db-push.mjs dev --functions     # also deploy supabase/functions/invite-user
 *   node scripts/db-push.mjs dev --dry-run       # only show what would be pushed
 * Needs: Supabase CLI logged in (supabase login). Windows / macOS / Linux.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const [envName, ...flags] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(new URL('../supabase/environments.json', import.meta.url), 'utf8'));
const env = cfg[envName];
if (!env || envName.startsWith('_')) { console.error('Usage: node scripts/db-push.mjs <dev|production> [--functions] [--dry-run]'); process.exit(2); }
if (/REPLACE_WITH/.test(env.projectRef)) { console.error(`Set the ${envName} projectRef in supabase/environments.json first.`); process.exit(2); }

const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
const out = (cmd, args) => execFileSync(cmd, args, { shell: process.platform === 'win32' }).toString().trim();

const branch = out('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
const dirty = out('git', ['status', '--porcelain']);
if (branch !== env.branch) { console.error(`Refusing: ${envName} deploys from branch "${env.branch}" but you are on "${branch}".`); process.exit(1); }
if (dirty) { console.error('Refusing: you have uncommitted changes. Commit them first so what is deployed is what is in git.'); process.exit(1); }

if (envName === 'production') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`You are about to change the PRODUCTION database (${env.projectRef}).\nType "push production" to continue: `);
  rl.close();
  if (answer.trim() !== 'push production') { console.error('Cancelled.'); process.exit(1); }
}

console.log(`\n> linking to ${envName} (${env.projectRef})`);
if (sh('supabase', ['link', '--project-ref', env.projectRef]).status !== 0) process.exit(1);
console.log('\n> pending migrations');
const dry = sh('supabase', ['db', 'push', '--dry-run']);
if (dry.status !== 0 || flags.includes('--dry-run')) process.exit(dry.status ?? 0);
if (sh('supabase', ['db', 'push']).status !== 0) process.exit(1);
if (flags.includes('--functions')) {
  console.log('\n> deploying invite-user');
  if (sh('supabase', ['functions', 'deploy', 'invite-user', '--project-ref', env.projectRef]).status !== 0) process.exit(1);
  console.log('Reminder: set the secret once per project:  supabase secrets set SITE_URL=<app url> --project-ref ' + env.projectRef);
}
console.log(`\nDone. ${envName} is up to date.`);
