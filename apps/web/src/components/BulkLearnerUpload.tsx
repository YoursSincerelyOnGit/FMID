import { useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { parseCsv } from '../lib/csv';
import { downloadText } from '../lib/register';
import type { Cohort } from '../lib/models';
import { Pill } from './ui';

type Row = { line: number; full_name: string; email: string; cohort_id: string | null; error: string | null };
type Outcome = { email: string; status: 'created' | 'skipped' | 'failed'; message?: string };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const CHUNK = 25;
const TEMPLATE = 'full_name,email,cohort\r\nThando Nkosi,thando@example.com,FMID Cyber Security 2026\r\nAyesha Daniels,ayesha@example.com,\r\n';

/** Admin tool: CSV -> preview with validation -> create learners in chunks (invite-user Edge Function). */
export function BulkLearnerUpload({ cohorts, onDone }: { cohorts: Cohort[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [defaultCohort, setDefaultCohort] = useState('');
  const [mode, setMode] = useState<'invite' | 'silent'>('invite');
  const [rows, setRows] = useState<Row[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<Outcome[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const cohortByName = useMemo(() => new Map(cohorts.map((c) => [c.name.trim().toLowerCase(), c.id])), [cohorts]);
  const valid = rows.filter((r) => !r.error);

  const reset = () => { setRows([]); setResults(null); setFileError(null); setProgress(0); if (fileRef.current) fileRef.current.value = ''; };

  async function onFile(file: File) {
    reset();
    if (file.size > 1024 * 1024) return setFileError('File is too large (max 1 MB).');
    const table = parseCsv(await file.text());
    if (table.length < 2) return setFileError('The file needs a header row and at least one learner.');
    const head = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
    const iName = head.findIndex((h) => ['full_name', 'name', 'fullname'].includes(h));
    const iEmail = head.findIndex((h) => ['email', 'email_address'].includes(h));
    const iCohort = head.findIndex((h) => ['cohort', 'cohort_name'].includes(h));
    if (iName < 0 || iEmail < 0) return setFileError('Header must contain "full_name" and "email" (and optionally "cohort"). Download the template.');
    if (table.length - 1 > 500) return setFileError('At most 500 learners per upload.');
    const seen = new Set<string>();
    setRows(table.slice(1).map((r, i) => {
      const full_name = (r[iName] ?? '').trim(); const email = (r[iEmail] ?? '').trim().toLowerCase(); const cohortName = iCohort >= 0 ? (r[iCohort] ?? '').trim() : '';
      let error: string | null = null; let cohort_id: string | null = null;
      if (!full_name) error = 'Missing full name';
      else if (!EMAIL_RE.test(email)) error = 'Not a valid email';
      else if (seen.has(email)) error = 'Duplicate email in this file';
      else if (cohortName) { cohort_id = cohortByName.get(cohortName.toLowerCase()) ?? null; if (!cohort_id) error = `Unknown cohort "${cohortName}"`; }
      if (email) seen.add(email);
      return { line: i + 2, full_name, email, cohort_id, error };
    }));
  }

  async function submit() {
    setBusy(true); setResults(null); setProgress(0);
    const out: Outcome[] = [];
    for (let i = 0; i < valid.length; i += CHUNK) {
      const chunk = valid.slice(i, i + CHUNK);
      const { data, error } = await supabase.functions.invoke('invite-user', {
        body: { mode, cohort_id: defaultCohort || null, users: chunk.map((r) => ({ email: r.email, full_name: r.full_name, cohort_id: r.cohort_id })) },
      });
      if (error) {
        let msg = 'The server could not process this batch.';
        try { const b = await (error as unknown as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep generic */ }
        chunk.forEach((r) => out.push({ email: r.email, status: 'failed', message: msg }));
      } else out.push(...((data as { results: Outcome[] }).results ?? []));
      setProgress(Math.min(i + CHUNK, valid.length));
    }
    setResults(out); setBusy(false); onDone();
  }

  const count = (s: Outcome['status']) => results?.filter((r) => r.status === s).length ?? 0;
  if (!open) return <div style={{ marginBottom: 14 }}><button className="btn" onClick={() => setOpen(true)}>Bulk upload learners (CSV)</button></div>;

  return (
    <div className="card stack">
      <div className="row between"><h3 style={{ margin: 0 }}>Bulk upload learners</h3><button className="btn quiet" onClick={() => { reset(); setOpen(false); }}>Close</button></div>
      <p className="muted" style={{ margin: 0 }}>CSV with columns <b>full_name</b>, <b>email</b> and optionally <b>cohort</b> (the exact cohort name). Up to 500 learners.{' '}
        <button className="btn quiet" onClick={() => downloadText('fmid-learners-template.csv', '\uFEFF' + TEMPLATE)}>Download template</button></p>
      <div className="grid3">
        <label className="f">CSV file<input ref={fileRef} type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} /></label>
        <label className="f">Cohort for rows without one<select value={defaultCohort} onChange={(e) => setDefaultCohort(e.target.value)} disabled={busy}><option value="">None</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="f">How learners get access<select value={mode} onChange={(e) => setMode(e.target.value as 'invite' | 'silent')} disabled={busy}>
          <option value="invite">Email each learner an invitation</option>
          <option value="silent">Create accounts without email (learners use “Forgot password”)</option></select></label>
      </div>
      {mode === 'invite' && rows.length > 20 && <p className="muted" style={{ margin: 0 }}>Heads-up: Supabase’s built-in email sender allows only a handful of emails per hour. For large groups use “without email”, or configure a custom SMTP provider first.</p>}
      {fileError && <div className="banner err" role="alert">{fileError}</div>}

      {rows.length > 0 && !results && (<>
        <div className="row"><Pill bg="#dcfce7" color="#166534">{valid.length} ready</Pill>{rows.length - valid.length > 0 && <Pill bg="#fee2e2" color="#991b1b">{rows.length - valid.length} with problems (will be skipped)</Pill>}</div>
        <div className="tablewrap" style={{ maxHeight: 280, overflowY: 'auto' }}><table>
          <thead><tr><th>Line</th><th>Name</th><th>Email</th><th>Cohort</th><th /></tr></thead>
          <tbody>{rows.slice(0, 200).map((r) => (
            <tr key={r.line} style={r.error ? { background: '#fef2f2' } : undefined}>
              <td>{r.line}</td><td>{r.full_name}</td><td>{r.email}</td><td>{cohorts.find((c) => c.id === (r.cohort_id ?? defaultCohort))?.name ?? <span className="muted">none</span>}</td>
              <td>{r.error ? <span style={{ color: 'var(--bad)' }}>{r.error}</span> : '✓'}</td></tr>))}</tbody>
        </table></div>
        {rows.length > 200 && <p className="muted" style={{ margin: 0 }}>Showing the first 200 rows; all {rows.length} are processed.</p>}
        <div className="row"><button className="btn primary" disabled={busy || valid.length === 0} onClick={submit}>{busy ? `Creating… ${progress}/${valid.length}` : `Create ${valid.length} learner(s)`}</button><button className="btn" disabled={busy} onClick={reset}>Clear</button></div>
      </>)}

      {results && (<>
        <div className="row"><Pill bg="#dcfce7" color="#166534">{count('created')} created</Pill><Pill bg="#fef3c7" color="#92400e">{count('skipped')} skipped</Pill>{count('failed') > 0 && <Pill bg="#fee2e2" color="#991b1b">{count('failed')} failed</Pill>}</div>
        <div className="tablewrap" style={{ maxHeight: 260, overflowY: 'auto' }}><table><thead><tr><th>Email</th><th>Result</th></tr></thead>
          <tbody>{results.filter((r) => r.status !== 'created').map((r) => <tr key={r.email}><td>{r.email}</td><td>{r.status}: {r.message}</td></tr>)}
            {results.every((r) => r.status === 'created') && <tr><td colSpan={2}>All learners were created.</td></tr>}</tbody></table></div>
        <div className="row">
          <button className="btn" onClick={() => downloadText('fmid-upload-results.csv', '\uFEFF' + ['email,result,message', ...results.map((r) => `"${r.email}","${r.status}","${(r.message ?? '').replace(/"/g, '""')}"`)].join('\r\n'))}>Download results</button>
          <button className="btn primary" onClick={reset}>Upload another file</button></div>
      </>)}
    </div>
  );
}
