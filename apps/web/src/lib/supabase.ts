import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createLocalClient } from './local/client';

/**
 * Which backend the app talks to:
 *   - LOCAL (default when no Supabase settings exist, or VITE_BACKEND=local): the built-in local backend that runs
 *     inside the Vite server on localhost. No Supabase, no Docker. Data lives in apps/web/.local-data/.
 *   - SUPABASE: set VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY in .env.dev.local (see docs/ENVIRONMENTS.md).
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const USE_LOCAL_BACKEND = import.meta.env.VITE_BACKEND === 'local' || !url || !key;

// The local client implements the subset of the supabase-js API this app uses, with the same result shapes.
export const supabase: SupabaseClient = USE_LOCAL_BACKEND
  ? (createLocalClient() as unknown as SupabaseClient)
  : createClient(url!, key!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
