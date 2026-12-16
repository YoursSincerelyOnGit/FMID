import { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { useAutoRefresh, useNow } from '../../lib/useNow';
import { getPosition, query, rpc, uploadFile } from '../../lib/api/rpc';
import { addDays, dateOf, fmtDay, saStart, saToday, sessionPhase, sessionWindow } from '../../lib/time';
import { METHOD_LABEL, STATUS_LABEL, type AttendanceRow, type CoursePage, type SessionRow } from '../../lib/models';
import { CourseHero } from '../../components/CourseHero';
import { Icon } from '../../components/Icon';
import { ActivityBadge, Empty, ErrorBanner, Loading, OkBanner, Page, Pill, StatusPill } from '../../components/ui';

type Placement = { starts_on: string; ends_on: string; locations: { name: string } | null };
type Announcement = { message: string; published_at: string };
type Data = { announcementUnavailable?: boolean; announcement: Announcement | null; sessions: SessionRow[]; mine: Record<string, AttendanceRow>; course: CoursePage | null; placements: Placement[] };
const MAX_FILES = 5;
const MIN_REASON = 10;
/** "Starts in 25 min" for sessions within the next two hours; nothing otherwise. */
const startsIn = (iso: string, now: number) => { const m = Math.ceil((new Date(iso).getTime() - now) / 60_000); return m > 0 && m <= 120 ? `Starts in ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}` : null; };
/** Errors that mean "you cannot prove you are at the venue", so the off-site option is offered. */
const isOutOfRange = (e: unknown) => e instanceof Error && /from the site|Could not get your location|does not support location|No placement site/i.test(e.message);

export default function LearnerToday() {
  const { profile } = useAuth();
  const today = saToday();
  const { data, error, loading, reload, setData } = useLoad<Data>(async () => {
    if (!profile?.cohort_id) return { announcement: null, sessions: [], mine: {}, course: null, placements: [] };
    await rpc('sweep_sessions').catch(() => undefined);   // opens / closes sessions that are due (safety net for the cron job)
    const [course, sessions, placements, announcement] = await Promise.all([
      query<CoursePage>(supabase.from('cohorts').select('name, course_title, welcome_text, description, objectives, cover_path').eq('id', profile.cohort_id).single()),
      query<SessionRow[]>(
      supabase.from('sessions').select('*, locations(name)').eq('cohort_id', profile.cohort_id)
        .gte('starts_at', saStart(today)).lt('starts_at', saStart(addDays(today, 15))).order('starts_at')),
      query<Placement[]>(supabase.from('learner_placements').select('starts_on, ends_on, locations(name)')
        .eq('learner_id', profile.id).lte('starts_on', addDays(today, 14)).gte('ends_on', today).order('starts_on', { ascending: false })),
      supabase.from('cohort_announcements').select('message, published_at').eq('cohort_id', profile.cohort_id).maybeSingle(),
    ]);
    const ids = sessions.map((s) => s.id);
    const att = ids.length
      ? await query<AttendanceRow[]>(supabase.from('attendance').select('*').eq('learner_id', profile.id).in('session_id', ids))
      : [];
    return { announcement: announcement.data, announcementUnavailable: !!announcement.error, sessions, mine: Object.fromEntries(att.map((a) => [a.session_id, a])), course, placements };
  }, [profile?.id, profile?.cohort_id, today]);
  const act = useAction();
  const now = useNow();
  useAutoRefresh(reload);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);   // session whose status just changed: its pill pops once
  const fileRef = useRef<HTMLInputElement>(null);
  const evidenceFor = useRef<string | null>(null);
  const [offsiteFor, setOffsiteFor] = useState<string | null>(null);
  const [claim, setClaim] = useState({ reason: '', files: [] as File[] });
  const claimFiles = useRef<HTMLInputElement>(null);

  if (!profile) return null;
  if (!profile.cohort_id) return <Page title="Today"><Empty icon="people">You are not assigned to a cohort yet. Ask your programme administrator.</Empty></Page>;
  if (loading && !data) return <Loading what="Loading your schedule…" />;
  if (!data && error) return <Page title="Today"><ErrorBanner msg={error} /><button className="btn" onClick={reload}>Retry schedule</button></Page>;

  const put = (a: AttendanceRow) => { setFresh(a.session_id); setTimeout(() => setFresh(null), 1200); setData((d) => (d ? { ...d, mine: { ...d.mine, [a.session_id]: a } } : d)); }; // optimistic: show it instantly

  const checkIn = (s: SessionRow) => { setBusyId(s.id); act.run(async () => {
    try {
      const pos = s.verification_method === 'remote' ? null : await getPosition();
      put(await rpc<AttendanceRow>('mark_attendance', { p_session_id: s.id, p_lat: pos?.coords.latitude ?? null, p_lng: pos?.coords.longitude ?? null }));
    } catch (e) {
      if (isOutOfRange(e)) setOffsiteFor(s.id);   // too far / no GPS: offer "mark me present anyway, with a reason"
      throw e;
    }
  }).finally(() => setBusyId(null)); };

  const submitEvidence = (file: File) => { const sid = evidenceFor.current; if (!sid) return; setBusyId(sid); act.run(async () => {
    const path = await uploadFile('evidence', profile.id, file);
    put(await rpc<AttendanceRow>('submit_evidence', { p_session_id: sid, p_evidence_path: path }));
  }).finally(() => setBusyId(null)); };

  // Off-site claim: reason is mandatory, files/photos are optional. The facilitator approves or corrects it.
  const submitClaim = (s: SessionRow) => {
    if (claim.reason.trim().length < MIN_REASON) { act.setError(`Please explain why you are not at the venue (at least ${MIN_REASON} characters).`); return; }
    setBusyId(s.id);
    act.run(async () => {
      const pos = await getPosition().catch(() => null);   // best effort: a failing GPS may be the very reason for the claim
      const paths: string[] = [];
      for (const f of claim.files) paths.push(await uploadFile('evidence', profile.id, f));
      put(await rpc<AttendanceRow>('submit_offsite_claim', {
        p_session_id: s.id, p_reason: claim.reason.trim(), p_evidence_paths: paths,
        p_lat: pos?.coords.latitude ?? null, p_lng: pos?.coords.longitude ?? null }));
      setOffsiteFor(null); setClaim({ reason: '', files: [] });
    }, 'Sent. Your facilitator will review your request.').finally(() => setBusyId(null));
  };
  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...claim.files, ...Array.from(list)];
    if (next.length > MAX_FILES) act.setError(`You can attach at most ${MAX_FILES} files.`);
    setClaim({ ...claim, files: next.slice(0, MAX_FILES) });
  };

  const sessions = data?.sessions ?? [];
  const venue = (session: SessionRow) => {
    if (session.verification_method === 'remote') return 'Remote';
    if (session.verification_method !== 'placement_site') return session.locations?.name ?? 'Venue pending';
    const day = dateOf(session.starts_at);
    const site = data?.placements.find((p) => p.starts_on <= day && p.ends_on >= day)?.locations;
    return site?.name ?? 'Host site pending';
  };
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const later = sessions.filter((s) => dateOf(s.starts_at) > today);

  return (
    <>
    {data?.course && <CourseHero page={data.course} />}
    <Page title="Today" headingLevel={data?.course ? 2 : 1} sub="Your scheduled activity, where it takes place, and your check-in.">
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      {data?.announcementUnavailable && <p className="muted">Cohort announcements are temporarily unavailable.</p>}
      {data?.announcement && <section className="card" aria-labelledby="announcement-heading">
        <div className="row between"><h2 id="announcement-heading" className="section-heading">Announcement</h2><time className="muted" dateTime={data.announcement.published_at}>{fmtDay(dateOf(data.announcement.published_at))}</time></div>
        <p className="announcement-text">{data.announcement.message}</p>
      </section>}
      <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) submitEvidence(f); e.target.value = ''; }} />
      <input ref={claimFiles} type="file" accept="application/pdf,image/jpeg,image/png" multiple hidden
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      {todays.length === 0 ? <Empty icon="calendar">No sessions scheduled for today.</Empty> : todays.map((s) => {
        const mine = data?.mine[s.id];
        const phase = sessionPhase(s, now);
        const gps = s.verification_method === 'geofence' || s.verification_method === 'placement_site';
        return (
          <div key={s.id} className="card session">
            <div className="row between" style={{ alignItems: 'flex-start' }}>
              <div>
                <h3>{s.title}</h3>
                <ActivityBadge type={s.activity_type} />
                {!mine && phase === 'open' && s.verification_method !== 'manual' && <> <Pill tone="live" pulse>Check-in open</Pill></>}
                {!mine && phase === 'scheduled' && startsIn(s.starts_at, now) && <> <Pill tone="neutral">{startsIn(s.starts_at, now)}</Pill></>}
                <div className="meta"><span><Icon name="pin" />{venue(s)}</span><span><Icon name="clock" />{sessionWindow(s)}</span></div>
                <p className="muted" style={{ margin: '6px 0 0' }}>Check-in: {METHOD_LABEL[s.verification_method]}</p>
              </div>
              <div className="session-action">
                {mine ? (<>
                  <StatusPill status={mine.status} label={STATUS_LABEL[mine.status]} fresh={fresh === s.id} />
                  {/* GPS check-ins and system rows are verified automatically; only an off-site / evidence claim waits */}
                  <div className="muted">{mine.facilitator_verified_at ? (mine.source === 'rpc' && ['evidence', 'remote'].includes(mine.verification_method_used ?? '') ? <><Icon name="check" size={14} /> Approved by your facilitator</> : <><Icon name="check" size={14} /> Recorded</>) : 'Waiting for facilitator approval'}</div>
                </>) : s.verification_method === 'manual' ? <span className="muted">Your facilitator marks attendance</span>
                  : phase === 'scheduled' ? <span className="muted">Check-in not open yet</span>
                  : phase === 'ended' ? <span className="muted">Session ended</span>
                  : s.verification_method === 'evidence'
                    ? <button className="btn primary" disabled={busyId === s.id} aria-busy={busyId === s.id} onClick={() => { evidenceFor.current = s.id; fileRef.current?.click(); }}>{busyId === s.id ? 'Sending…' : 'Check in with evidence'}</button>
                    : (<div className="stack">
                        <button className="btn primary" disabled={busyId === s.id} aria-busy={busyId === s.id} onClick={() => checkIn(s)}>{busyId === s.id ? 'Checking in…' : 'Check in'}</button>
                        {gps && offsiteFor !== s.id && <button className="btn" disabled={busyId === s.id} onClick={() => { act.setError(null); setOffsiteFor(s.id); }}>Not at the venue?</button>}
                      </div>)}
              </div>
            </div>
            {mine?.note && mine.verification_method_used === 'evidence' && <p className="muted" style={{ margin: '8px 0 0' }}>Your reason: “{mine.note}”</p>}
            {!mine && gps && phase === 'open' && offsiteFor === s.id && (
              <div className="stack" style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                <strong>Request off-site attendance</strong>
                <p className="muted" style={{ margin: 0 }}>Your facilitator will see your reason and files and decide whether to approve it. Your location is attached if your GPS works.</p>
                <label className="f">Why are you not at the venue? (required)
                  <textarea rows={3} minLength={MIN_REASON} value={claim.reason} onChange={(e) => setClaim({ ...claim, reason: e.target.value })} placeholder="e.g. Writing my Microsoft exam at the test centre; confirmation attached." />
                </label>
                <div className="row">
                  <button type="button" className="btn" disabled={claim.files.length >= MAX_FILES} onClick={() => claimFiles.current?.click()}><Icon name="paperclip" /> Add files or photos</button>
                  <span className="muted">PDF, JPG or PNG, up to 5 files, 5 MB each (optional)</span>
                </div>
                {claim.files.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="row between"><span>{f.name} <span className="muted">({Math.max(1, Math.round(f.size / 1024))} KB)</span></span>
                    <button type="button" className="btn" onClick={() => setClaim({ ...claim, files: claim.files.filter((_, j) => j !== i) })}>Remove</button></div>))}
                <div className="row">
                  <button className="btn primary" aria-busy={busyId === s.id} disabled={busyId === s.id || claim.reason.trim().length < MIN_REASON} onClick={() => submitClaim(s)}>{busyId === s.id ? 'Sending…' : 'Send for approval'}</button>
                  <button className="btn" disabled={busyId === s.id} onClick={() => { setOffsiteFor(null); setClaim({ reason: '', files: [] }); }}>Cancel</button>
                </div>
              </div>)}
          </div>
        );
      })}
      <h2>Coming up (next 14 days)</h2>
      {later.length === 0 ? <p className="muted">Nothing scheduled.</p> : (
        <div className="card" style={{ padding: 0 }}>
          {later.map((s) => (
            <div key={s.id} className="upnext">
              <div className="when"><b>{fmtDay(dateOf(s.starts_at))}</b><span className="muted">{sessionWindow(s)}</span></div>
              <div className="what"><span>{s.title}</span><ActivityBadge type={s.activity_type} /><span className="muted"><Icon name="pin" size={14} /> {venue(s)}</span></div>
            </div>
          ))}
        </div>
      )}
    </Page>
    </>
  );
}
