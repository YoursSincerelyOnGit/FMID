import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Role } from '../lib/roles';

export type Profile = {
  id: string; full_name: string | null; email: string | null; role: Role;
  cohort_id: string | null; is_active: boolean; consented_at: string | null;
};
type AuthValue = {
  session: Session | null; user: User | null; profile: Profile | null; loading: boolean;
  signOut: () => Promise<void>; refreshProfile: () => void;
};
const AuthContext = createContext<AuthValue | null>(null);

/** Fetches the profile ONCE per signed-in user and shares it with the whole app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  // tagged with the user id so a previous user's profile is never shown after switching accounts
  const [fetched, setFetched] = useState<{ userId: string; profile: Profile | null } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, next) => { setSession(next); setReady(true); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase.from('profiles').select('id, full_name, email, role, cohort_id, is_active, consented_at').eq('id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('Failed to load profile:', error);
        setFetched({ userId, profile: error ? null : ((data as Profile | null) ?? null) });
      });
    return () => { cancelled = true; };
  }, [userId, tick]);

  const user = session?.user ?? null;
  const current = user && fetched?.userId === user.id ? fetched.profile : undefined; // undefined = still loading
  const profile = current && current.is_active ? current : null;                     // inactive = no access
  const loading = !ready || (!!user && current === undefined);

  const signOut = async () => { await supabase.auth.signOut(); setFetched(null); };
  const refreshProfile = useCallback(() => setTick((t) => t + 1), []);
  return <AuthContext.Provider value={{ session, user, profile, loading, signOut, refreshProfile }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
