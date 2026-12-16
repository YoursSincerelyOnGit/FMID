import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { fmtDateTime } from '../../lib/time';
import { Empty, ErrorBanner, Loading, Page, StatusPill } from '../../components/ui';

type Issue = { id: string; category: string; description: string; status: string; assignee_id: string | null; created_at: string; profiles: { full_name: string | null; email: string | null } | null };
type Msg = { id: string; body: string; created_at: string; profiles: { full_name: string | null } | null };

function Thread({ issue, reload }: { issue: Issue; reload: () => void }) {
  const { profile } = useAuth();
  const msgs = useLoad(() => query<Msg[]>(supabase.from('issue_messages').select('id, body, created_at, profiles(full_name)').eq('issue_id', issue.id).order('created_at')), [issue.id]);
  const act = useAction(); const [body, setBody] = useState('');
  const patch = (p: Record<string, unknown>) => act.run(async () => { await write(supabase.from('issues').update(p).eq('id', issue.id)); reload(); });
  return (
    <div style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
      <ErrorBanner msg={act.error ?? msgs.error} />
      {msgs.data?.map((m) => <p key={m.id} style={{ margin: '4px 0' }}><strong>{m.profiles?.full_name}</strong> <span className="muted">{fmtDateTime(m.created_at)}</span><br />{m.body}</p>)}
      <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await write(supabase.from('issue_messages').insert({ issue_id: issue.id, author_id: profile!.id, body })); setBody(''); msgs.reload(); }); }}>
        <input style={{ flex: 1 }} placeholder="Reply to the learner…" value={body} onChange={(e) => setBody(e.target.value)} required />
        <button className="btn" disabled={act.busy}>Reply</button>
      </form>
      <div className="row" style={{ marginTop: 8 }}>
        {issue.assignee_id !== profile?.id && <button className="btn" onClick={() => patch({ assignee_id: profile!.id })}>Assign to me</button>}
        {issue.status !== 'in_progress' && <button className="btn" onClick={() => patch({ status: 'in_progress' })}>Mark in progress</button>}
        {issue.status !== 'resolved' && <button className="btn good" onClick={() => patch({ status: 'resolved' })}>Resolve</button>}
        {issue.status === 'resolved' && <button className="btn" onClick={() => patch({ status: 'open' })}>Reopen</button>}
      </div>
    </div>
  );
}

export default function ManagerIssues() {
  const [filter, setFilter] = useState<'active' | 'resolved'>('active');
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => query<Issue[]>(
    supabase.from('issues').select('id, category, description, status, assignee_id, created_at, profiles!issues_reporter_id_fkey(full_name, email)')
      .in('status', filter === 'active' ? ['open', 'in_progress'] : ['resolved']).order('created_at', { ascending: false })), [filter]);
  return (
    <Page title="Issues" sub="Everything learners have reported." actions={<>
      <button className={`btn ${filter === 'active' ? 'primary' : ''}`} onClick={() => setFilter('active')}>Open</button>
      <button className={`btn ${filter === 'resolved' ? 'primary' : ''}`} onClick={() => setFilter('resolved')}>Resolved</button></>}>
      <ErrorBanner msg={error} />
      {loading && !data ? <Loading /> : !data?.length ? <Empty icon={filter === 'resolved' ? 'checkCircle' : 'message'}>
        {filter === 'resolved' ? 'No resolved issues.' : 'No open issues.'}
      </Empty> : data.map((i) => (
        <div key={i.id} className="card">
          <div className="row between"><span><strong>{i.profiles?.full_name}</strong> · {i.category}</span><span><StatusPill status={i.status} /> <span className="muted">{fmtDateTime(i.created_at)}</span></span></div>
          <p style={{ margin: '6px 0' }}>{i.description}</p>
          <button className="btn" onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Close' : 'Open'}</button>
          {open === i.id && <Thread issue={i} reload={reload} />}
        </div>))}
    </Page>
  );
}
