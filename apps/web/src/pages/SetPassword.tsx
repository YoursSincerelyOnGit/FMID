import { useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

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
    <form onSubmit={submit} style={{ maxWidth: 360, display: 'grid', gap: 12 }}>
      <h1>Set your password</h1>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required />
      {error && <p role="alert" style={{ color: 'crimson' }}>{error}</p>}
      <button>Save password</button>
    </form>
  );
}
