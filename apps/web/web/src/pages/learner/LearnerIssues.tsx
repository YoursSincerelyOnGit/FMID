import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { fmtDateTime } from '../../lib/time';
import { Empty, ErrorBanner, Field, Loading, Modal, OkBanner, Page, StatusPill, titleCase } from '../../components/ui';

export const ISSUE_CATEGORIES = ['attendance', 'leave', 'facilities', 'training', 'other'] as const;
type Issue = { id: string; category: string; description: string; status: string; created_at: string };
type Msg = { id: string; body: string; created_at: string; author_id: string; profiles: { full_name: string | null } | null };

function Thread({ issue }: { issue: Issue }) {
  const { profile } = useAuth();
  const { data, reload } = useLoad(() => query<Msg[]>(supabase.from('issue_messages').select('id, body, created_at, author_id, profiles(full_name)').eq('issue_id', issue.id).order('created_at')), [issue.id]);
  const act = useAction(); const [body, setBody] = useState('');
  return (
    <div style={{ marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
      {data?.map((m) => <p key={m.id} style={{ margin: '4px 0' }}><strong>{m.author_id === profile?.id ? 'You' : m.profiles?.full_name ?? 'Staff'}</strong> <span className="muted">{fmtDateTime(m.created_at)}</span><br />{m.body}</p>)}
      <ErrorBanner msg={act.error} />
      <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await write(supabase.from('issue_messages').insert({ issue_id: issue.id, author_id: profile!.id, body })); setBody(''); reload(); }); }}>
        <input style={{ flex: 1 }} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a reply…" required />
        <button className="btn" disabled={act.busy}>Send</button>
      </form>
    </div>
  );
}

export default function LearnerIssues() {
  const { profile } = useAuth();
  const { data, error, loading, reload } = useLoad(() => query<Issue[]>(supabase.from('issues').select('id, category, description, status, created_at').eq('reporter_id', profile!.id).order('created_at', { ascending: false })), [profile?.id]);
  const act = useAction();
  const [category, setCategory] = useState<string>('attendance'); const [description, setDescription] = useState('');
  const [open, setOpen] = useState<string | null>(null);   // which conversation is expanded
  const [reporting, setReporting] = useState(false);          // the Report an issue pop-up
  const wa = import.meta.env.VITE_WHATSAPP_NUMBER as string | undefined;

  const submit = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await write(supabase.from('issues').insert({ reporter_id: profile!.id, category, description }));
    setDescription(''); setReporting(false); reload();
  }, 'Issue logged. A manager will respond here.'); };

  return (
    <Page title="Report an Issue" sub="Something not right? Tell us here. Use this page for attendance mistakes, leave questions, venue or facility problems and anything about your training. A manager reads every report and replies in the conversation under it, so you always have a record. For something urgent, use the WhatsApp button."
      actions={<>
        {wa && <a className="btn" href={`https://wa.me/${wa}?text=${encodeURIComponent('Hi, I need help with: ')}`} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>}
        <button className="btn primary" onClick={() => { act.setError(null); setReporting(true); }}>Report an issue</button>
      </>}>
      <ErrorBanner msg={error ?? (reporting ? null : act.error)} /><OkBanner msg={act.ok} />
      <Modal open={reporting} onClose={() => setReporting(false)} title="Report an issue">
      <ErrorBanner msg={act.error} />
      <form onSubmit={submit} className="stack">
        <Field label="Category"><select value={category} onChange={(e) => setCategory(e.target.value)}>{ISSUE_CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</select></Field>
        <Field label="What happened? (at least 10 characters)"><textarea rows={4} required minLength={10} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <button className="btn primary" disabled={act.busy}>{act.busy ? 'Sending…' : 'Submit'}</button>
      </form>
      </Modal>
      <h2>My reports</h2>
      {loading && !data ? <Loading /> : !data?.length ? <Empty>You have not reported anything.</Empty> : data.map((i) => (
        <div key={i.id} className="card">
          <div className="row between"><strong>{titleCase(i.category)}</strong><span><StatusPill status={i.status} /> <span className="muted">{fmtDateTime(i.created_at)}</span></span></div>
          <p style={{ margin: '6px 0' }}>{i.description}</p>
          <button className="btn" onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Hide conversation' : 'Conversation'}</button>
          {open === i.id && <Thread issue={i} />}
        </div>))}
    </Page>
  );
}
