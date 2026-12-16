import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, write } from '../../lib/api/rpc';
import { fmtDateTime } from '../../lib/time';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';

type Feedback = { id: string; message: string; created_at: string; profiles: { full_name: string | null } | null };

export default function BetaGuide() {
  const { profile } = useAuth();
  const feedback = useLoad(() => query<Feedback[]>(supabase.from('beta_feedback')
    .select('id, message, created_at, profiles(full_name)').order('created_at', { ascending: false }).limit(50)), [profile?.id]);
  const act = useAction();
  const [message, setMessage] = useState('');
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !message.trim()) return;
    act.run(async () => {
      await write(supabase.from('beta_feedback').insert({ author_id: profile.id, page: '/beta', message: message.trim() }));
      setMessage('');
      feedback.reload();
    }, 'Feedback sent.');
  };
  const reviewer = profile?.role === 'dedat' || profile?.role === 'admin' || profile?.role === 'manager';

  return (
    <Page title="Beta Guide" sub="This is a test version loaded with demo data.">
      <section className="card stack">
        <h2>Review the Digital Register</h2>
        {reviewer ? <>
          <ol>
            <li>Open Reports &amp; Export and choose the demo cohort and review dates.</li>
            <li>Compare the attendance totals with the Verification sheet in Excel. Check the facilitator’s name and time for each roster and the manager’s signature for the period.</li>
            <li>Try an unsigned date range and check the DRAFT label in the preview and download.</li>
            <li>Check ordinary and extended leave in the Leave sheet. Record any field, format or workflow changes Finance needs below.</li>
          </ol>
          <div><Link className="btn primary" to="/reports">Open reports</Link></div>
        </> : profile?.role === 'facilitator' ? <>
          <p>Schedule an activity, review any off-site claim on its roster, then sign the finished roster. The manager can find your signature in Sign-off.</p>
          <div><Link className="btn primary" to="/facilitator/verification">Open verification</Link></div>
        </> : <>
          <p>Check your activity and venue on Today. Try an off-site claim, request leave or report a concern to the manager.</p>
          <div><Link className="btn primary" to="/learner">Open today’s schedule</Link></div>
        </>}
      </section>
      <form onSubmit={send} className="card stack">
        <h2>Review feedback</h2>
        <ErrorBanner msg={act.error} /><OkBanner msg={act.ok} />
        <Field label="What should change before approval?">
          <textarea rows={4} required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)}
            placeholder="Include the screen or export, what you expected and what you saw." />
        </Field>
        <div><button className="btn primary" disabled={act.busy || !message.trim()}>Send feedback</button></div>
      </form>
      <section className="card">
        <h2>{profile?.role === 'admin' ? 'Latest reviewer feedback' : 'Your feedback'}</h2>
        <ErrorBanner msg={feedback.error} />
        {feedback.loading ? <Loading /> : !feedback.data?.length ? <Empty icon="message">No feedback yet.</Empty> :
          <div className="tablewrap"><table>
            <thead><tr><th>Submitted by</th><th>When</th><th>Feedback</th></tr></thead>
            <tbody>{feedback.data.map((entry) => <tr key={entry.id}><td>{entry.profiles?.full_name ?? '—'}</td>
              <td>{fmtDateTime(entry.created_at)}</td><td style={{ whiteSpace: 'pre-wrap' }}>{entry.message}</td></tr>)}</tbody>
          </table></div>}
      </section>
    </Page>
  );
}
