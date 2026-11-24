/**
 * A stand-in for the supabase-js client that talks to the local backend (/local-api, see apps/web/local-backend).
 * It implements exactly the calls the app uses, with the same shapes ({ data, error, count }),
 * so no page had to change. src/lib/supabase.ts decides which client the app gets.
 */
type Json = Record<string, unknown>;
type Err = { code?: string; message: string; status?: number; details?: null; hint?: null };
type Result<T = unknown> = { data: T | null; error: Err | null; count?: number | null };
type Session = { access_token: string; user: { id: string; email: string } };
type Listener = (event: string, session: Session | null) => void;

const API = '/local-api';
const KEY = 'fmid.local.session';

function loadSession(): Session | null {
  try { const s = localStorage.getItem(KEY); return s ? (JSON.parse(s) as Session) : null; } catch { return null; }
}
let session: Session | null = loadSession();
const listeners = new Set<Listener>();
function setSession(next: Session | null, event: string) {
  session = next;
  try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  listeners.forEach((l) => l(event, next));
}

async function call<T>(path: string, body?: unknown, init: RequestInit = {}): Promise<{ ok: boolean; status: number; json: T }> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (session) headers.Authorization = `Bearer ${session.access_token}`;
  if (body !== undefined && !(body instanceof Blob)) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API}/${path}`, { method: 'POST', ...init, headers, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
  } catch {
    return { ok: false, status: 0, json: { error: { code: 'network', message: 'The local server is not reachable. Is `npm run dev` running?' } } as T };
  }
  const json = (await res.json().catch(() => ({}))) as T;
  if (res.status === 401 && session && path !== 'auth/login') setSession(null, 'SIGNED_OUT');   // data was reset: sign out cleanly
  return { ok: res.ok, status: res.status, json };
}
const errorOf = (j: unknown): Err => ((j as { error?: Err }).error ?? { message: 'Something went wrong' });

// ---------------------------------------------------------------- query builder (from / select / filters / writes)
type Filter = { col: string; op: string; value: unknown };
class QueryBuilder implements PromiseLike<Result> {
  private q: { table: string; action: 'select' | 'insert' | 'update' | 'delete'; select?: string; returning?: boolean; filters: Filter[];
    order: { col: string; asc: boolean }[]; limit?: number; single?: 'single' | 'maybe'; count?: boolean; head?: boolean; values?: unknown };
  constructor(table: string) { this.q = { table, action: 'select', filters: [], order: [] }; }

  select(columns = '*', opts?: { count?: 'exact'; head?: boolean }) {
    if (this.q.action === 'select') this.q.select = columns; else { this.q.returning = true; this.q.select = columns; }
    if (opts?.count) this.q.count = true;
    if (opts?.head) this.q.head = true;
    return this;
  }
  insert(values: unknown) { this.q.action = 'insert'; this.q.values = values; return this; }
  update(values: unknown) { this.q.action = 'update'; this.q.values = values; return this; }
  delete() { this.q.action = 'delete'; return this; }
  private f(col: string, op: string, value: unknown) { this.q.filters.push({ col, op, value }); return this; }
  eq(col: string, v: unknown) { return this.f(col, 'eq', v); }
  neq(col: string, v: unknown) { return this.f(col, 'neq', v); }
  gt(col: string, v: unknown) { return this.f(col, 'gt', v); }
  gte(col: string, v: unknown) { return this.f(col, 'gte', v); }
  lt(col: string, v: unknown) { return this.f(col, 'lt', v); }
  lte(col: string, v: unknown) { return this.f(col, 'lte', v); }
  in(col: string, v: unknown[]) { return this.f(col, 'in', v); }
  is(col: string, v: null | boolean) { return this.f(col, 'is', v); }
  order(col: string, opts?: { ascending?: boolean }) { this.q.order.push({ col, asc: opts?.ascending ?? true }); return this; }
  limit(n: number) { this.q.limit = n; return this; }
  single() { this.q.single = 'single'; if (this.q.action !== 'select') this.q.returning = true; return this; }
  maybeSingle() { this.q.single = 'maybe'; if (this.q.action !== 'select') this.q.returning = true; return this; }

  private async run(): Promise<Result> {
    const r = await call<{ data?: unknown; count?: number | null; error?: Err }>('query', this.q);
    return r.ok ? { data: r.json.data ?? null, error: null, count: r.json.count ?? null } : { data: null, error: errorOf(r.json), count: null };
  }
  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run().then(ok, bad);
  }
}

// ---------------------------------------------------------------- the client
export function createLocalClient() {
  return {
    from: (table: string) => new QueryBuilder(table),

    rpc: async (fn: string, args?: Json): Promise<Result> => {
      const r = await call<{ data?: unknown; error?: Err }>(`rpc/${fn}`, args ?? {});
      return r.ok ? { data: r.json.data ?? null, error: null } : { data: null, error: errorOf(r.json) };
    },

    functions: {
      invoke: async (name: string, opts?: { body?: unknown }) => {
        const r = await call<Json>(`functions/${name}`, opts?.body ?? {});
        if (r.ok) return { data: r.json, error: null };
        // same shape as supabase-js FunctionsHttpError: the response body is on error.context
        return { data: null, error: { name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code',
          context: new Response(JSON.stringify(r.json), { status: r.status || 500 }) } };
      },
    },

    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, file: Blob, opts?: { contentType?: string }) => {
          const r = await call<Json>(`storage/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, file,
            { method: 'PUT', headers: { 'Content-Type': opts?.contentType ?? (file.type || 'application/octet-stream') } });
          return r.ok ? { data: { path }, error: null } : { data: null, error: errorOf(r.json) };
        },
        createSignedUrl: async (path: string) => {
          if (!session) return { data: null, error: { message: 'Not signed in' } };
          const url = `${window.location.origin}${API}/storage/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}?token=${encodeURIComponent(session.access_token)}`;
          return { data: { signedUrl: url }, error: null };
        },
      }),
    },

    auth: {
      getSession: async () => {
        if (session) {
          const r = await call<Json>('auth/me', undefined, { method: 'GET' });
          if (!r.ok && r.status !== 0) setSession(null, 'SIGNED_OUT');
        }
        return { data: { session }, error: null };
      },
      onAuthStateChange: (cb: Listener) => {
        listeners.add(cb);
        return { data: { subscription: { unsubscribe: () => { listeners.delete(cb); } } } };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const r = await call<Session & { error?: Err }>('auth/login', { email, password });
        if (!r.ok) return { data: { session: null, user: null }, error: { status: r.status, ...errorOf(r.json) } };
        setSession({ access_token: r.json.access_token, user: r.json.user }, 'SIGNED_IN');
        return { data: { session, user: r.json.user }, error: null };
      },
      signOut: async () => { await call('auth/logout', {}); setSession(null, 'SIGNED_OUT'); return { error: null }; },
      // there is no email locally: new accounts start with the local demo password (see README)
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async ({ password }: { password?: string }) => {
        const r = await call<{ user?: Session['user']; error?: Err }>('auth/password', { password });
        return r.ok ? { data: { user: r.json.user }, error: null } : { data: { user: null }, error: errorOf(r.json) };
      },
    },
  };
}
