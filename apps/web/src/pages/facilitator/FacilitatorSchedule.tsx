import { useMemo, useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, rpc } from '../../lib/api/rpc';
import { addDays, fmtDay, isWeekend, saToday, saTs } from '../../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type VerificationMethod } from '../../lib/models';
import { ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';

type Opt = { id: string; name: string };

export default function FacilitatorSchedule() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const { data, error, loading } = useLoad(async () => {
    const [links, locations, holidays] = await Promise.all([
      query<{ cohorts: Opt | Opt[] | null }[]>(supabase.from('cohort_facilitators').select('cohorts(id, name)').eq('facilitator_id', profile!.id)),
      query<Opt[]>(supabase.from('locations').select('id, name').eq('is_active', true).order('name')),
      query<{ holiday_on: string }[]>(supabase.from('public_holidays').select('holiday_on')),
    ]);
    return { cohorts: links.flatMap((l) => (Array.isArray(l.cohorts) ? l.cohorts : l.cohorts ? [l.cohorts] : [])), locations, holidays: new Set(holidays.map((h) => h.holiday_on)) };
  }, [profile?.id]);
  const act = useAction();
  const [f, setF] = useState({ title: '', cohort: '', location: '', activity: 'microsoft' as ActivityType, method: 'geofence' as VerificationMethod,
    from: saToday(), to: saToday(), start: '08:00', end: '16:00', openEnded: false, weekdaysOnly: true, skipHolidays: true });

  const dates = useMemo(() => {
    const out: string[] = []; if (!f.from || !f.to || f.to < f.from) return out;
    for (let d = f.from; d <= f.to && out.length < 200; d = addDays(d, 1)) {
      if (f.weekdaysOnly && isWeekend(d)) continue;
      if (f.skipHolidays && data?.holidays.has(d)) continue;
      out.push(d);
    }
    return out;
  }, [f.from, f.to, f.weekdaysOnly, f.skipHolidays, data]);

  if (loading && !data) return <Loading />;
  const submit = (e: SyntheticEvent) => { e.preventDefault();
    if (!f.openEnded && f.end <= f.start) return act.setError('End time must be after the start time.');
    if (!dates.length) return act.setError('No dates selected.');
    act.run(async () => {
      const rows = dates.map((d) => ({ cohort_id: f.cohort, location_id: f.location, title: f.title || ACTIVITY[f.activity].label,
        activity_type: f.activity, verification_method: f.method, starts_at: saTs(d, f.start),
        // open-ended: no planned end, the facilitator ends the session manually (the database sets an end-of-day safety cap)
        ...(f.openEnded ? { open_ended: true } : { ends_at: saTs(d, f.end) }) }));
      await rpc('create_sessions', { p_rows: rows });   // one call, one transaction
      nav('/facilitator');
    });
  };
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  return (
    <Page title="Schedule" sub="Create one session or a whole block at once. Times are South African time.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {data && data.cohorts.length === 0 && <ErrorBanner msg="You are not assigned to any cohort yet. Ask an admin to assign you." />}
      <form onSubmit={submit} className="card stack">
        <Field label="Title (optional)"><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Defaults to the activity name" /></Field>
        <div className="grid3">
          <Field label="Cohort"><select required value={f.cohort} onChange={(e) => set('cohort', e.target.value)}><option value="">Select…</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Location"><select required value={f.location} onChange={(e) => set('location', e.target.value)}><option value="">Select…</option>{data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Activity type"><select value={f.activity} onChange={(e) => set('activity', e.target.value as ActivityType)}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
          <Field label="How attendance is verified"><select value={f.method} onChange={(e) => set('method', e.target.value as VerificationMethod)}>
            {(['geofence', 'placement_site', 'evidence', 'manual'] as const).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></Field>
          <Field label="First day"><input type="date" required value={f.from} onChange={(e) => set('from', e.target.value)} /></Field>
          <Field label="Last day (same as first for one session)"><input type="date" required min={f.from} value={f.to} onChange={(e) => set('to', e.target.value)} /></Field>
          <Field label="Start time"><input type="time" required value={f.start} onChange={(e) => set('start', e.target.value)} /></Field>
          {!f.openEnded && <Field label="End time"><input type="time" required value={f.end} onChange={(e) => set('end', e.target.value)} /></Field>}
        </div>
        <div className="row">
          <label className="row"><input type="checkbox" checked={f.openEnded} onChange={(e) => set('openEnded', e.target.checked)} /> No fixed end time (I will end the session myself)</label>
          <label className="row"><input type="checkbox" checked={f.weekdaysOnly} onChange={(e) => set('weekdaysOnly', e.target.checked)} /> Weekdays only</label>
          <label className="row"><input type="checkbox" checked={f.skipHolidays} onChange={(e) => set('skipHolidays', e.target.checked)} /> Skip public holidays</label>
        </div>
        <p className="muted" style={{ margin: 0 }}>{dates.length} session(s): {dates.slice(0, 6).map(fmtDay).join(', ')}{dates.length > 6 ? ' …' : ''}</p>
        <div><button className="btn primary" disabled={act.busy || !dates.length}>{act.busy ? 'Scheduling…' : `Create ${dates.length} session(s)`}</button></div>
      </form>
    </Page>
  );
}
