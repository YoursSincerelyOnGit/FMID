import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { useAutoRefresh, useNow } from '../../lib/useNow';
import { query, rpc, write } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDay, saStart, saToday, saTs, sessionPhase, sessionWindow, timeOf } from '../../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type SessionRow, type VerificationMethod } from '../../lib/models';
import { Icon } from '../../components/Icon';
import FacilitatorSchedule from './FacilitatorSchedule';
import { allPages, validPeriod } from '../../lib/registerData';
import { ActivityBadge, Empty, ErrorBanner, Field, Loading, OkBanner, Page, Pill } from '../../components/ui';

type Att = { session_id: string; status: string; facilitator_verified_at: string | null };
type Opt = { id: string; name: string };
type Announcement = { message: string };
type Result = { sessions_done: number; sessions_skipped: number; records_verified: number };
type EditForm = { title: string; location: string; activity: ActivityType; method: VerificationMethod; date: string; start: string; end: string };

export default function FacilitatorToday() {
  const { profile } = useAuth();
  const today = saToday();
  const [from, setFrom] = useState(addDays(today, -7));
  const [to, setTo] = useState(addDays(today, 14));
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'schedule' | 'now'>('schedule');
  const validDates = validPeriod(from, to);
  const { data, error, loading, reload } = useLoad(async () => {
    await rpc('sweep_sessions').catch(() => undefined);   // closes finished sessions and records absentees (safety net for the cron job)
    const [sessions, links, locations] = await Promise.all([
      validDates ? allPages((first, last) => query<SessionRow[]>(supabase.from('sessions').select('*, cohorts(name), locations(name)')
        .gte('starts_at', saStart(from)).lt('starts_at', saStart(addDays(to, 1))).order('starts_at').order('id').range(first, last))) : Promise.resolve([]),
      query<{ cohorts: Opt | Opt[] | null }[]>(supabase.from('cohort_facilitators').select('cohorts(id, name)').eq('facilitator_id', profile!.id)),
      query<Opt[]>(supabase.from('locations').select('id, name').eq('is_active', true).order('name')),
    ]);
    const cohorts = links.flatMap((l) => (Array.isArray(l.cohorts) ? l.cohorts : l.cohorts ? [l.cohorts] : []));
    const ids = sessions.map((s) => s.id);
    const groups = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
    const cohortIds = [...new Set(sessions.map((s) => s.cohort_id))];
    const [att, learners] = await Promise.all([
      Promise.all(groups.map((ids) => allPages((first, last) => query<Att[]>(supabase.from('attendance').select('session_id, status, facilitator_verified_at').in('session_id', ids).order('id').range(first, last))))).then((rows) => rows.flat()),
      cohortIds.length ? allPages((first, last) => query<{ id: string; cohort_id: string }[]>(supabase.from('profiles').select('id, cohort_id')
        .eq('role', 'learner').eq('is_active', true).in('cohort_id', cohortIds).order('id').range(first, last))) : Promise.resolve([]),
    ]);
    const learnerCounts = new Map<string, number>();
    for (const learner of learners) learnerCounts.set(learner.cohort_id, (learnerCounts.get(learner.cohort_id) ?? 0) + 1);
    const marks = new Map<string, { here: number; pending: number }>();
    for (const row of att) {
      const stat = marks.get(row.session_id) ?? { here: 0, pending: 0 };
      if (row.status === 'present' || row.status === 'late') stat.here++;
      if (!row.facilitator_verified_at) stat.pending++;
      marks.set(row.session_id, stat);
    }
    return { from, to, sessions, cohorts, locations, learnerCounts, marks };
  }, [profile?.id, from, to, validDates]);
  const act = useAction();
  const announcementAct = useAction();
  const [announcementCohort, setAnnouncementCohort] = useState('');
  const [announcementDraft, setAnnouncementDraft] = useState<string | null>(null);
  const announcement = useLoad(async () => ({
    cohort: announcementCohort,
    row: announcementCohort ? await query<Announcement | null>(supabase.from('cohort_announcements')
      .select('message').eq('cohort_id', announcementCohort).maybeSingle()) : null,
  }), [announcementCohort]);
  const currentAnnouncement = announcement.data?.cohort === announcementCohort ? announcement.data.row?.message ?? '' : '';
  const announcementText = announcementDraft ?? currentAnnouncement;
  const now = useNow();
  useAutoRefresh(reload);
  const [live, setLive] = useState({ cohort: '', location: '', title: '', activity: 'other' as ActivityType, end: '', method: 'remote' as VerificationMethod });
  const [editing, setEditing] = useState<string | null>(null);
  const [ef, setEf] = useState<EditForm | null>(null);

  if (loading && !data) return <Loading />;
  const periodData = data?.from === from && data.to === to ? data : null;
  const searchTerm = search.trim().toLowerCase();
  const sessions = (periodData?.sessions ?? []).filter((s) => [s.title, s.cohorts?.name, s.locations?.name, ACTIVITY[s.activity_type]?.label]
    .some((value) => value?.toLowerCase().includes(searchTerm)));
  const phaseOf = (s: SessionRow) => sessionPhase(s, now);
  const stat = (s: SessionRow) => {
    const marks = periodData?.marks.get(s.id);
    return { here: marks?.here ?? 0, expected: periodData?.learnerCounts.get(s.cohort_id) ?? 0, hasRows: !!marks, pending: marks?.pending ?? 0 };
  };
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const others = sessions.filter((s) => dateOf(s.starts_at) !== today);
  // The "Approve all" button exists ONLY when a finished session really has something waiting for approval.
  const endedWithPending = sessions.filter((s) => phaseOf(s) === 'ended' && stat(s).pending > 0);
  const pendingFinished = endedWithPending.reduce((n, s) => n + stat(s).pending, 0);

  const showCreated = (days: string[]) => {
    setSearch('');
    if (!validDates || days[0] < from) setFrom(days[0]);
    if (!validDates || days[days.length - 1] > to) setTo(days[days.length - 1]);
    reload();
  };
  const startLive = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await rpc('start_session_now', { p_cohort: live.cohort, p_location: live.method === 'remote' ? null : live.location, p_title: live.title.trim() || ACTIVITY[live.activity].label, p_activity: live.activity, p_method: live.method, p_end: live.end ? saTs(today, live.end) : null });
    setLive({ ...live, title: '', end: '' }); showCreated([today]);
  }, 'Session started.'); };
  const remove = (s: SessionRow) => { if (!window.confirm(`Delete "${s.title}"?`)) return; act.run(async () => { const deleted = await query<{ id: string }[]>(supabase.from('sessions').delete().eq('id', s.id).select('id')); if (!deleted.length) throw new Error('This session could not be deleted.'); reload(); }); };
  const approveAll = () => act.run(async () => {
    const r = await rpc<Result>('verify_sessions', { p_session_ids: endedWithPending.map((s) => s.id) });
    act.setOk(`${r.records_verified} record(s) approved across ${r.sessions_done} finished session(s)${r.sessions_skipped ? ` (${r.sessions_skipped} skipped: still running or already signed off)` : ''}.`);
    reload();
  });

  // ---- edit a session (only before it starts; the database enforces the same rule) ----
  const startEdit = (s: SessionRow) => {
    act.setError(null); setEditing(s.id);
    setEf({ title: s.title, location: s.location_id ?? '', activity: s.activity_type, method: s.verification_method, date: dateOf(s.starts_at), start: timeOf(s.starts_at), end: timeOf(s.ends_at) });
  };
  const saveEdit = (s: SessionRow) => { if (!ef) return; act.run(async () => {
    if (ef.method !== 'remote' && !ef.location) throw new Error('Select a location.');
    if (!s.open_ended && ef.end <= ef.start) throw new Error('End time must be after the start time.');
    if (saTs(ef.date, ef.start) <= new Date().toISOString()) throw new Error('The new start time must be in the future. A session that has started can no longer be moved.');
    const patch: Record<string, unknown> = {
      title: ef.title.trim() || ACTIVITY[ef.activity].label, activity_type: ef.activity, location_id: ef.method === 'remote' ? null : ef.location,
      verification_method: ef.method, starts_at: saTs(ef.date, ef.start),
      ends_at: s.open_ended ? saStart(addDays(ef.date, 1)) : saTs(ef.date, ef.end),
    };
    const rows = await query<{ id: string }[]>(supabase.from('sessions').update(patch).eq('id', s.id).select('id'));
    if (!rows.length) throw new Error('You can only edit sessions that you created.');
    setEditing(null); setEf(null); reload();
  }, 'Session updated.'); };
  const setE = <K extends keyof EditForm>(k: K, v: EditForm[K]) => setEf((p) => (p ? { ...p, [k]: v } : p));

  const Card = (s: SessionRow) => {
    const st = stat(s); const phase = phaseOf(s);
    const canEdit = s.facilitator_id === profile?.id && phase === 'scheduled' && !st.hasRows && new Date(s.starts_at).getTime() > now;
    const locs = [...(data?.locations ?? [])];
    if (s.location_id && !locs.some((l) => l.id === s.location_id)) {
      locs.push({ id: s.location_id, name: s.locations?.name ?? 'Current location' });
    }
    return (
      <div key={s.id} className="card session">
        <div className="row between">
          <div>
            <h3>{s.title} {phase === 'open' ? <Pill tone="ok">Check-in open</Pill> : phase === 'ended' ? <Pill>Ended</Pill> : <Pill>Scheduled</Pill>}</h3>
            <ActivityBadge type={s.activity_type} />
            <div className="meta"><span><Icon name="people" />{s.cohorts?.name}</span><span><Icon name="pin" />{s.verification_method === 'remote' ? 'Remote' : s.locations?.name}</span><span><Icon name="calendar" />{fmtDay(dateOf(s.starts_at))}</span><span><Icon name="clock" />{sessionWindow(s)}</span></div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{st.here}<span className="muted"> / {st.expected} here</span></div>
            {st.pending > 0 && <Pill tone="warn" icon="alert">{st.pending} to review</Pill>}
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              {canEdit && editing !== s.id && <button className="btn" onClick={() => startEdit(s)}>Edit</button>}
              <Link className="btn primary" to={`/sessions/${s.id}`}>Open roster</Link>
            </div>
          </div>
        </div>
        {!st.hasRows && s.facilitator_id === profile?.id && <details className="secondary-actions"><summary>More actions</summary><button className="btn quiet" disabled={act.busy} onClick={() => remove(s)}>Delete session</button></details>}
        {editing === s.id && ef && (
          <div className="stack" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <strong>Edit session</strong>
            <div className="grid3">
              <Field label="Title"><input value={ef.title} onChange={(e) => setE('title', e.target.value)} /></Field>
              {ef.method !== 'remote' && <Field label="Location"><select value={ef.location} onChange={(e) => setE('location', e.target.value)}><option value="">Select…</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
              <Field label="Activity type"><select value={ef.activity} onChange={(e) => setE('activity', e.target.value as ActivityType)}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
              <Field label="How attendance is verified"><select value={ef.method} onChange={(e) => setE('method', e.target.value as VerificationMethod)}>
                {(['remote', 'geofence', 'placement_site', 'evidence', 'manual'] as const).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></Field>
              <Field label="Date"><input type="date" min={today} value={ef.date} onChange={(e) => setE('date', e.target.value)} /></Field>
              <Field label="Start time"><input type="time" value={ef.start} onChange={(e) => setE('start', e.target.value)} /></Field>
              {!s.open_ended && <Field label="End time"><input type="time" value={ef.end} onChange={(e) => setE('end', e.target.value)} /></Field>}
            </div>
            <div className="row"><button className="btn primary" disabled={act.busy} onClick={() => saveEdit(s)}>Save changes</button><button className="btn" onClick={() => { setEditing(null); setEf(null); }}>Cancel</button></div>
          </div>)}
      </div>); };

  return (
    <Page title="Sessions" sub="Start a session now or schedule it ahead. Times are South African time."
      actions={<button type="button" className="btn primary" aria-expanded={createOpen} aria-controls="create-session" onClick={() => setCreateOpen(!createOpen)}>
        {createOpen ? 'Hide session form' : 'Create a session'}
      </button>}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <div id="create-session" hidden={!createOpen}>
      <section className="card stack">
        <h2 className="section-heading">Create a session</h2>
        <div className="row" aria-label="When to start">
          <button className="btn" aria-pressed={createMode === 'schedule'} onClick={() => setCreateMode('schedule')}>Schedule</button>
          <button className="btn" aria-pressed={createMode === 'now'} onClick={() => setCreateMode('now')}>Start now</button>
        </div>
        {createMode === 'schedule' ? <FacilitatorSchedule cohorts={data?.cohorts ?? []} locations={data?.locations ?? []} onCreated={showCreated} /> : (
          <form onSubmit={startLive} className="stack">
            <div className="grid3">
              <Field label="Cohort"><select required value={live.cohort} onChange={(e) => setLive({ ...live, cohort: e.target.value })}><option value="">Select…</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              {live.method !== 'remote' && <Field label="Location"><select required value={live.location} onChange={(e) => setLive({ ...live, location: e.target.value })}><option value="">Select…</option>{data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
              <Field label="Activity"><select value={live.activity} onChange={(e) => setLive({ ...live, activity: e.target.value as ActivityType })}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
              <Field label="Title (optional)"><input value={live.title} onChange={(e) => setLive({ ...live, title: e.target.value })} /></Field>
              <Field label="End time (optional)"><input type="time" value={live.end} onChange={(e) => setLive({ ...live, end: e.target.value })} /></Field>
              <Field label="Attendance method"><select value={live.method} onChange={(e) => setLive({ ...live, method: e.target.value as VerificationMethod })}>
                {(['remote', 'geofence', 'placement_site', 'evidence', 'manual'] as const).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></Field>
            </div>
            <p className="muted">Starts immediately. Leave the end time blank to end it manually.</p>
            <div><button className="btn primary" disabled={act.busy || !data?.cohorts.length}>Start session</button></div>
          </form>
        )}
        <p className="muted">Remote check-ins require facilitator approval. Use venue GPS for on-site check-ins or host-site GPS for assigned placements. Learners elsewhere can request facilitator review. Use Daily presence when attendance is required independently of a class.</p>
      </section>
      </div>
      <details className="card">
        <summary>Cohort announcement</summary>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); announcementAct.run(async () => {
          await write(supabase.from('cohort_announcements').upsert({
            cohort_id: announcementCohort, message: announcementText.trim(), published_at: new Date().toISOString(),
          }));
          announcement.reload();
        }, 'Announcement published.'); }}>
          <ErrorBanner msg={announcement.error ?? announcementAct.error} /><OkBanner msg={announcementAct.ok} />
          <Field label="Cohort"><select value={announcementCohort} disabled={announcementAct.busy} onChange={(e) => {
            setAnnouncementCohort(e.target.value); setAnnouncementDraft(null); announcementAct.setError(null);
          }}><option value="">Select…</option>{data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {announcementCohort && <>
            <Field label="Message"><textarea rows={3} maxLength={1000} required value={announcementText} onChange={(e) => setAnnouncementDraft(e.target.value)} /></Field>
            <div className="row">
              <button className="btn primary" disabled={!announcementText.trim() || announcementAct.busy || announcement.loading || !!announcement.error}>Publish announcement</button>
              {currentAnnouncement && <button type="button" className="btn quiet" disabled={announcementAct.busy} onClick={() => announcementAct.run(async () => {
                await write(supabase.from('cohort_announcements').delete().eq('cohort_id', announcementCohort));
                setAnnouncementDraft(''); announcement.reload();
              }, 'Announcement removed.')}>Remove announcement</button>}
            </div>
          </>}
        </form>
      </details>
      <h2>Find sessions</h2>
      <div className="card grid3">
        <Field label="Search sessions"><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title, cohort, activity or venue" /></Field>
        <Field label="From"><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {!validDates && <ErrorBanner msg="Choose a valid date range." />}
      {loading && !periodData && <Loading what="Loading sessions…" />}
      {periodData && validDates && <>
      {pendingFinished > 0 && (
        <div className="card row between">
          <span><b>{pendingFinished}</b> record(s) waiting for your approval across finished sessions.</span>
          <button className="btn good" disabled={act.busy} onClick={approveAll}>Approve matching finished sessions</button>
        </div>)}
      <h2>Today</h2>
      {todays.length === 0 ? <Empty icon={search.trim() ? 'search' : 'calendar'}>No matching sessions today.</Empty> : todays.map(Card)}
      <h2>Other dates</h2>
      {others.length === 0 ? <Empty icon={search.trim() ? 'search' : 'calendar'}>No matching sessions on other dates.</Empty> : others.map(Card)}
      </>}
    </Page>
  );
}
