import { useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { ErrorBanner, Page } from '../../components/ui';

export default function SetPassword() {
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function submit(e: SyntheticEvent) {
    e.preventDefault();
    if (pw.length < 10) return setError('Use at least 10 characters.');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) setError('Could not set the password. Try again.'); else nav('/', { replace: true });
  }
  return (
    <Page title="Set your password">
      <form onSubmit={submit} className="card stack" style={{ maxWidth: 380 }}>
        <ErrorBanner msg={error} />
        <label className="f">New password (10+ characters)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required /></label>
        <button className="btn primary">Save password</button>
      </form>
    </Page>
  );
}
