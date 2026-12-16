import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc, write } from '../../lib/api/rpc';
import { allPages } from '../../lib/registerData';
import { roleLabel, type Role } from '../../lib/roles';
import type { Cohort } from '../../lib/models';
import { BulkLearnerUpload } from '../../components/BulkLearnerUpload';
import { ErrorBanner, Field, Loading, Modal, OkBanner, Page } from '../../components/ui';

type P = { id: string; full_name: string | null; email: string | null; role: Role; cohort_id: string | null; is_active: boolean; exit_on: string | null };
type LearnerContact = { learner_id: string; phone_number: string };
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
  const contacts = useLoad(() => allPages((first, last) => query<LearnerContact[]>(supabase.from('learner_whatsapp_contacts')
    .select('learner_id, phone_number').order('learner_id').range(first, last))), []);
  const contactAct = useAction();
  const [contactUser, setContactUser] = useState<P | null>(null);
  const [phone, setPhone] = useState('');
  const phones = new Map(contacts.data?.map((contact) => [contact.learner_id, contact.phone_number]));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteMode, setInviteMode] = useState<'single' | 'bulk'>('single');
  const [inv, setInv] = useState({ email: '', full_name: '', role: 'learner' as Role, cohort_id: '' });

  const patch = (id: string, p: Record<string, unknown>) => act.run(async () => { await rpc('admin_update_profile', { p_id: id, p_patch: p }); reload(); });
  const savePhone = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!contactUser) return;
    contactAct.run(async () => {
      const number = phone.replace(/[\s()-]/g, '').replace(/^\+/, '');
      if (number && !/^[1-9]\d{6,14}$/.test(number)) throw new Error('Enter the full number including its country code, for example +27.');
      const table = supabase.from('learner_whatsapp_contacts');
      await write(number
        ? table.upsert({ learner_id: contactUser.id, phone_number: number })
        : table.delete().eq('learner_id', contactUser.id));
      contacts.reload();
      setContactUser(null);
    }, 'Learner phone number updated.');
  };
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
      <OkBanner msg={contactAct.ok} />
      {contacts.error && <p className="muted">Learner phone numbers are unavailable. Check that the contacts migration is applied.</p>}
      <Modal open={!!contactUser} onClose={() => setContactUser(null)} title="Learner phone number">
        <form className="stack" onSubmit={savePhone}>
          <ErrorBanner msg={contactAct.error} />
          <Field label={`Phone number for ${contactUser?.full_name ?? 'learner'}`}>
            <input type="tel" autoComplete="off" value={phone} onChange={(event) => setPhone(event.target.value)} disabled={contactAct.busy} />
          </Field>
          <p className="muted">Include the country code. Clear the field to remove the number.</p>
          <div><button className="btn primary" disabled={contactAct.busy}>Save number</button></div>
        </form>
      </Modal>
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
            <td><strong>{u.full_name}</strong><div className="muted">{u.email}</div>
              {u.role === 'learner' && u.is_active && contacts.data && !contacts.error && (
                <button type="button" className="btn quiet" disabled={contacts.loading || contactAct.busy} onClick={() => {
                  const number = phones.get(u.id);
                  setPhone(number ? `+${number}` : '');
                  contactAct.setError(null);
                  setContactUser(u);
                }}>{phones.has(u.id) ? 'Edit phone number' : 'Add phone number'}</button>
              )}
            </td>
            <td><select value={u.role} disabled={self} onChange={(e) => patch(u.id, { role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select></td>
            <td>{u.role === 'learner' ? <select value={u.cohort_id ?? ''} onChange={(e) => patch(u.id, { cohort_id: e.target.value })}><option value="">—</option>{data.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select> : <span className="muted">n/a</span>}</td>
            <td>{u.role === 'learner' && <input type="date" value={u.exit_on ?? ''} onChange={(e) => patch(u.id, { exit_on: e.target.value })} title="No absences are recorded after this date" />}</td>
            <td><input type="checkbox" checked={u.is_active} disabled={self} onChange={(e) => patch(u.id, { is_active: e.target.checked })} /></td>
          </tr>); })}</tbody>
      </table></div>
    </Page>
  );
}
