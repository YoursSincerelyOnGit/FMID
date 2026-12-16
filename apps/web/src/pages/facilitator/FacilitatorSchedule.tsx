import { useMemo, useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc } from '../../lib/api/rpc';
import { addDays, fmtDay, isWeekend, saToday, saTs, timeOf } from '../../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type VerificationMethod } from '../../lib/models';
import { ErrorBanner, Field, Loading, OkBanner } from '../../components/ui';

type Opt = { id: string; name: string };

export default function FacilitatorSchedule({ cohorts, locations, onCreated }: { cohorts: Opt[]; locations: Opt[]; onCreated: (days: string[]) => void }) {
  const { data: holidays, error, loading } = useLoad(async () => new Set((await query<{ holiday_on: string }[]>(
    supabase.from('public_holidays').select('holiday_on'),
  )).map((h) => h.holiday_on)), []);
  const act = useAction();
  const [f, setF] = useState(() => {
    const firstDay = timeOf(new Date()) < '08:00' ? saToday() : addDays(saToday(), 1);
    return { title: '', cohort: '', location: '', activity: 'microsoft' as ActivityType, method: 'remote' as VerificationMethod,
      from: firstDay, to: firstDay, start: '08:00', end: '16:00', openEnded: false };
  });

  const dates = useMemo(() => {
    const out: string[] = []; if (!f.from || !f.to || f.to < f.from) return out;
    for (let d = f.from; d <= f.to && out.length <= 200; d = addDays(d, 1)) {
      if (f.from !== f.to && (isWeekend(d) || holidays?.has(d))) continue;
      out.push(d);
    }
    return out;
  }, [f.from, f.to, holidays]);

  if (loading && !holidays) return <Loading />;
  const submit = (e: SyntheticEvent) => { e.preventDefault();
    if (!f.openEnded && f.end <= f.start) return act.setError('End time must be after the start time.');
    if (dates.length && saTs(dates[0], f.start) <= new Date().toISOString()) return act.setError('Choose a future start time, or use Start now.');
    if (!dates.length || dates.length > 200) return act.setError('Choose a range with 1–200 session dates.');
    act.run(async () => {
      const rows = dates.map((d) => ({ cohort_id: f.cohort, location_id: f.method === 'remote' ? null : f.location, title: f.title.trim() || ACTIVITY[f.activity].label,
        activity_type: f.activity, verification_method: f.method, starts_at: saTs(d, f.start),
        // open-ended: no planned end, the facilitator ends the session manually (the database sets an end-of-day safety cap)
        ...(f.openEnded ? { open_ended: true } : { ends_at: saTs(d, f.end) }) }));
      await rpc('create_sessions', { p_rows: rows });   // one call, one transaction
      onCreated(dates);
    }, `${dates.length} ${dates.length === 1 ? 'session' : 'sessions'} scheduled.`);
  };
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  return (
    <>
      <ErrorBanner msg={error} /><OkBanner msg={act.ok} />
      {!cohorts.length && <ErrorBanner msg="You are not assigned to any cohort yet. Ask an admin to assign you." />}
      <form onSubmit={submit} className="stack">
        <ErrorBanner msg={act.error} />
        <Field label="Title (optional)"><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Defaults to the activity name" /></Field>
        <div className="grid3">
          <Field label="Cohort"><select required value={f.cohort} onChange={(e) => set('cohort', e.target.value)}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {f.method !== 'remote' && <Field label="Location"><select required value={f.location} onChange={(e) => set('location', e.target.value)}><option value="">Select…</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
          <Field label="Activity type"><select value={f.activity} onChange={(e) => set('activity', e.target.value as ActivityType)}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
          <Field label="How attendance is verified"><select value={f.method} onChange={(e) => set('method', e.target.value as VerificationMethod)}>
            {(['remote', 'geofence', 'placement_site', 'evidence', 'manual'] as const).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></Field>
          <Field label="First day"><input type="date" required min={saToday()} value={f.from} onChange={(e) => { const from = e.target.value; setF({ ...f, from, to: f.to <= f.from || f.to < from ? from : f.to }); }} /></Field>
          <Field label="Last day (same as first for one session)"><input type="date" required min={f.from} value={f.to} onChange={(e) => set('to', e.target.value)} /></Field>
          <Field label="Start time"><input type="time" required value={f.start} onChange={(e) => set('start', e.target.value)} /></Field>
          {!f.openEnded && <Field label="End time"><input type="time" required value={f.end} onChange={(e) => set('end', e.target.value)} /></Field>}
        </div>
        <div className="row">
          <label className="row"><input type="checkbox" checked={f.openEnded} onChange={(e) => set('openEnded', e.target.checked)} /> No fixed end time (I will end the session myself)</label>
        </div>
        {f.from !== f.to && <p className="muted">Date ranges skip weekends and public holidays.</p>}
        <p className="muted" style={{ margin: 0 }}>{dates.length > 200 ? 'Choose up to 200 session dates.' : dates.slice(0, 6).map(fmtDay).join(', ')}{dates.length > 6 && dates.length <= 200 ? ' …' : ''}</p>
        <div><button className="btn primary" disabled={act.busy || !!error || !cohorts.length || !dates.length || dates.length > 200}>
          {act.busy ? 'Scheduling…' : dates.length > 1 && dates.length <= 200 ? `Schedule ${dates.length} sessions` : 'Schedule session'}
        </button></div>
      </form>
    </>
  );
}
