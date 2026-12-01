import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction } from '../../lib/useLoad';
import { write } from '../../lib/api/rpc';
import { ErrorBanner, OkBanner, Page } from '../../components/ui';

export default function BetaGuide() {
  const { profile } = useAuth();
  const act = useAction(); const [msg, setMsg] = useState('');
  const send = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await write(supabase.from('beta_feedback').insert({ author_id: profile!.id, page: window.location.pathname, message: msg })); setMsg('');
  }, 'Thank you. Your feedback was recorded.'); };
  return (
    <Page title="Beta Guide" sub="Welcome. This is a test version loaded with demo data.">
      <div className="card"><h3>What the Digital Register does</h3>
        <p>Learners check in with their phone (GPS), facilitators verify each session, managers sign off a whole period (which locks it), and the register can be downloaded for DEDAT. Leave and issues are handled in the same place.</p>
        <h3>What to look at</h3>
        <ul><li><b>Register</b> – the learners × days grid with codes P / A / L / ML and verification marks.</li>
          <li><b>Reports &amp; Export</b> – CSV and print/PDF. Unsigned periods show DRAFT.</li>
          <li><b>Sign-off</b> (managers) – periods lock; even admins cannot edit locked records.</li></ul>
        <p className="muted">Your role: <b>{profile?.role}</b>. DEDAT reviewers can read everything but change nothing.</p></div>
      <form onSubmit={send} className="card stack" style={{ maxWidth: 560 }}>
        <h3>Feedback</h3><ErrorBanner msg={act.error} /><OkBanner msg={act.ok} />
        <textarea rows={4} required value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="What worked, what confused you, what is missing?" />
        <div><button className="btn primary" disabled={act.busy}>Send feedback</button></div>
      </form>
    </Page>
  );
}
