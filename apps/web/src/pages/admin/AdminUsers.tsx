import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc } from '../../lib/api/rpc';
import { roleLabel, type Role } from '../../lib/roles';
import type { Cohort } from '../../lib/models';
import { BulkLearnerUpload } from '../../components/BulkLearnerUpload';
import { ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';

type P = { id: string; full_name: string | null; email: string | null; role: Role; cohort_id: string | null; is_active: boolean; exit_on: string | null };
const ROLES = Object.keys(roleLabel) as Role[];

export default function AdminUsers() {
  const { profile } = useAuth();
  const { data, error, loading, reload } = useLoad(async () => {
    const [users, cohorts] = await Promise.all([
      query<P[]>(supabase.from('profiles').select('id, full_name, email, role, cohort_id, is_active, exit_on').order('full_name')),
      query<Cohort[]>(supabase.from('cohorts').select('*').order('name')),
    ]);
    return { users, cohorts };
  }, []);
  const act = useAction();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteMode, setInviteMode] = useState<'single' | 'bulk'>('single');
  const [inv, setInv] = useState({ email: '', full_name: '', role: 'learner' as Role, cohort_id: '' });

  const patch = (id: string, p: Record<string, unknown>) => act.run(async () => { await rpc('admin_update_profile', { p_id: id, p_patch: p }); reload(); });
  const invite = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    // Creating auth users needs the service-role key, which lives ONLY in the invite-user Edge Function.
    const { data: res, error } = await supabase.functions.invoke('invite-user', { body: { ...inv, cohort_id: inv.cohort_id || null } });
    if (error) {
      let msg = 'Could not send the invitation.';
      try { const b = await (error as unknown as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep generic */ }
      throw new Error(msg);
    }
    void res; setInv({ ...inv, email: '', full_name: '' }); reload();
  }, 'Invitation sent. The person gets an email to set a password.'); };

  if (loading && !data) return <Loading />;
  return (
    <Page title="Users" sub="Invite people, set roles, assign learners to a cohort. A learner's attendance obligation starts on the day they are assigned."
      actions={<button type="button" className="btn primary" aria-expanded={inviteOpen} aria-controls="invite-users" onClick={() => setInviteOpen(!inviteOpen)}>
        {inviteOpen ? 'Hide invitations' : 'Invite users'}
      </button>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div id="invite-users" hidden={!inviteOpen}>
        <section className="card stack" aria-label="Invite users">
          <div className="row" role="group" aria-label="Invitation method">
            <button type="button" className="btn" aria-pressed={inviteMode === 'single'} onClick={() => setInviteMode('single')}>Invite one user</button>
            <button type="button" className="btn" aria-pressed={inviteMode === 'bulk'} onClick={() => setInviteMode('bulk')}>Bulk upload learners (CSV)</button>
          </div>
          <div hidden={inviteMode !== 'single'}>
            <form onSubmit={invite} className="stack" aria-label="Invite one user">
              <div className="grid3">
                <Field label="Full name"><input required value={inv.full_name} onChange={(e) => setInv({ ...inv, full_name: e.target.value })} /></Field>
                <Field label="Email"><input type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
                <Field label="Role"><select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select></Field>
                {inv.role === 'learner' && <Field label="Cohort"><select value={inv.cohort_id} onChange={(e) => setInv({ ...inv, cohort_id: e.target.value })}><option value="">None yet</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
              </div>
              <div><button className="btn primary" disabled={act.busy}>Send invitation</button></div>
            </form>
          </div>
          <div hidden={inviteMode !== 'bulk'}>
            <BulkLearnerUpload cohorts={data?.cohorts ?? []} onDone={reload} />
          </div>
        </section>
      </div>
      <div className="tablewrap"><table>
        <thead><tr><th>Name</th><th>Role</th><th>Cohort</th><th>Exit date</th><th>Active</th></tr></thead>
        <tbody>{data?.users.map((u) => { const self = u.id === profile?.id; return (
          <tr key={u.id}>
            <td><strong>{u.full_name}</strong><div className="muted">{u.email}</div></td>
            <td><select value={u.role} disabled={self} onChange={(e) => patch(u.id, { role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select></td>
            <td>{u.role === 'learner' ? <select value={u.cohort_id ?? ''} onChange={(e) => patch(u.id, { cohort_id: e.target.value })}><option value="">—</option>{data.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select> : <span className="muted">n/a</span>}</td>
            <td>{u.role === 'learner' && <input type="date" value={u.exit_on ?? ''} onChange={(e) => patch(u.id, { exit_on: e.target.value })} title="No absences are recorded after this date" />}</td>
            <td><input type="checkbox" checked={u.is_active} disabled={self} onChange={(e) => patch(u.id, { is_active: e.target.checked })} /></td>
          </tr>); })}</tbody>
      </table></div>
    </Page>
  );
}
