import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { loadRowsForCohorts } from '../../lib/registerData';
import { addDays, monthRange, saStart, saToday } from '../../lib/time';
import { ACTIVITY } from '../../lib/models';
import { NEEDS_ATTENTION, WEEKDAYS, absencesByWeekday, approvalBacklog, checkInMix, learnersNeedingAttention, mondayOf, perfectAttendance, pct, punctuality, rate, rateByActivity, sparkPath, weeklyRates, counted } from '../../lib/metrics';
import type { Opt } from '../../lib/facilitatorData';
import { fmtDay } from '../../lib/time';
import { Bar, Empty, ErrorBanner, Loading, Pill } from '../ui';

/** "Cool stats" for facilitators. Everything is computed in the browser from register_rows (last 8 weeks); the rules live in lib/metrics.ts. */
export function InsightsPanel({ cohorts, cohortId }: { cohorts: Opt[]; cohortId: string | 'all' }) {
  const today = saToday();
  const ids = useMemo(() => (cohortId === 'all' ? cohorts.map((c) => c.id) : [cohortId]), [cohortId, cohorts]);
  const from = addDays(mondayOf(today), -49);
  const { data, error, loading } = useLoad(async () => {
    if (!ids.length) return null;
    const [byCohort, pending, upcoming] = await Promise.all([
      loadRowsForCohorts(ids, from, today),
      query<{ marked_at: string; sessions: { cohort_id: string } | { cohort_id: string }[] | null }[]>(supabase.from('attendance')
        .select('marked_at, sessions!inner(cohort_id, ends_at)').is('facilitator_verified_at', null).lt('sessions.ends_at', new Date().toISOString())),
      query<{ starts_at: string; activity_type: keyof typeof ACTIVITY; cohort_id: string }[]>(supabase.from('sessions').select('starts_at, activity_type, cohort_id')
        .gte('starts_at', saStart(today)).lt('starts_at', saStart(addDays(today, 7))).in('cohort_id', ids)),
    ]);
    const mine = pending.filter((p) => { const c = Array.isArray(p.sessions) ? p.sessions[0]?.cohort_id : p.sessions?.cohort_id; return !!c && ids.includes(c); });
    return { rows: Object.values(byCohort).flat(), pending: mine, upcoming };
  }, [ids.join(','), today]);

  const m = useMemo(() => {
    if (!data) return null;
    const { rows } = data;
    const month = monthRange(today).first;
    const weekly = weeklyRates(rows, today);
    const last = weekly[weekly.length - 1]; const prev = weekly[weekly.length - 2];
    const dow = absencesByWeekday(rows, today);
    return {
      total: counted(rows, today).length,
      rate: rate(rows, today), punct: punctuality(rows, today), weekly, trend: last?.rate !== null && prev?.rate !== null ? (last.rate! - prev.rate!) : null,
      dow, dowMax: Math.max(1, ...dow), byActivity: rateByActivity(rows, today), attention: learnersNeedingAttention(rows, today),
      mix: checkInMix(rows), perfect: perfectAttendance(rows, today, month), backlog: approvalBacklog(data.pending),
      week: Array.from({ length: 7 }, (_, i) => {
        const d = addDays(today, i); const day = data.upcoming.filter((u) => u.starts_at >= saStart(d) && u.starts_at < saStart(addDays(d, 1)));
        return { d, n: day.length, types: [...new Set(day.map((u) => ACTIVITY[u.activity_type]?.short ?? 'OT'))] };
      }),
    };
  }, [data, today]);

  if (!ids.length) return <Empty icon="folder">You are not assigned to a cohort yet.</Empty>;
  if (loading && !data) return <Loading />;
  if (!m) return <ErrorBanner msg={error} />;
  if (m.total === 0) return <><ErrorBanner msg={error} /><Empty icon="calendar">No past sessions with attendance yet. Insights appear as soon as sessions have run.</Empty></>;
  const spark = sparkPath(m.weekly.map((w) => w.rate));
  const mixTotal = m.mix.gps + m.mix.evidence + m.mix.manual;
  return (
    <>
      <ErrorBanner msg={error} />
      <div className="grid2">
        <div className="card">
          <h3>Attendance rate · last 8 weeks</h3>
          <div style={{ fontSize: 36, fontWeight: 800 }}>{pct(m.rate)} {m.trend !== null && <span className="muted" title="Change since the previous week">{m.trend > 0.005 ? '▲' : m.trend < -0.005 ? '▼' : '►'} {Math.abs(Math.round(m.trend * 100))} pts vs last week</span>}</div>
          <svg className="spark" viewBox="0 0 240 64" role="img" aria-label={`Weekly attendance rate: ${m.weekly.map((w) => pct(w.rate)).join(', ')}`}>
            <path d={spark.d} fill="none" stroke="var(--blue)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {spark.points.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r="3" fill="var(--indigo)" />)}
          </svg>
          <div className="muted">Present or late ÷ expected learner-sessions, leave days excluded.</div>
        </div>
        <div className="card">
          <h3>Punctuality</h3>
          <div style={{ fontSize: 36, fontWeight: 800 }}>{pct(m.punct === null ? null : 1 - m.punct)} <span className="muted">on time</span></div>
          <div className="muted">{m.punct === null ? 'No check-ins yet.' : `${pct(m.punct)} of arrivals were late.`}</div>
          <h3 style={{ marginTop: 16 }}>Approval backlog</h3>
          {m.backlog.count === 0 ? <Pill tone="ok" icon="check">Nothing waiting</Pill> : <Pill tone="warn" icon="alert">{m.backlog.count} waiting · oldest {m.backlog.oldestDays} day(s)</Pill>}
        </div>
      </div>
      <div className="grid2">
        <div className="card"><h3>Absences by weekday</h3>
          {WEEKDAYS.map((d, i) => <Bar key={d} label={d} value={m.dow[i]} max={m.dowMax} />)}</div>
        <div className="card"><h3>Attendance rate by activity</h3>
          {m.byActivity.length === 0 ? <p className="muted">No data yet.</p> : m.byActivity.map((a) => <Bar key={a.type} label={ACTIVITY[a.type].short} value={(a.rate ?? 0) * 100} max={100} text={pct(a.rate)} color={ACTIVITY[a.type].bg} />)}</div>
      </div>
      <div className="grid2">
        <div className="card"><h3>How people check in</h3>
          {mixTotal === 0 ? <p className="muted">No check-ins yet.</p> : <>
            <Bar label="GPS" value={m.mix.gps} max={mixTotal} text={pct(m.mix.gps / mixTotal)} />
            <Bar label="Evidence" value={m.mix.evidence} max={mixTotal} text={pct(m.mix.evidence / mixTotal)} />
            <Bar label="Marked by hand" value={m.mix.manual} max={mixTotal} text={pct(m.mix.manual / mixTotal)} /></>}</div>
        <div className="card"><h3>Next 7 days</h3>
          <div className="weekstrip">{m.week.map((w) => <div key={w.d}><span className="muted">{fmtDay(w.d).split(' ')[0]}</span><b>{w.n}</b><span className="muted">{w.types.join(' · ') || '–'}</span></div>)}</div></div>
      </div>
      <div className="grid2">
        <div className="card"><h3>Needs attention</h3>
          <p className="muted" style={{ marginTop: 0 }}>{NEEDS_ATTENTION.absences}+ absences in {NEEDS_ATTENTION.absenceWindowDays} days, or under {Math.round(NEEDS_ATTENTION.rate * 100)}% attendance in {NEEDS_ATTENTION.rateWindowDays} days.</p>
          {m.attention.length === 0 ? <Pill tone="ok" icon="check">Everyone is on track</Pill> : m.attention.slice(0, 10).map((a) => (
            <div key={a.id} className="row between" style={{ margin: '6px 0' }}><span>{a.name}</span><Pill tone="warn" icon="alert">{a.reason}</Pill></div>))}
          {m.attention.length > 0 && <p className="muted" style={{ marginBottom: 0 }}>Open a session roster from <Link to="/facilitator">Today and upcoming</Link> to follow up.</p>}</div>
        <div className="card"><h3>Perfect attendance this month</h3>
          {m.perfect.length === 0 ? <p className="muted">Nobody yet this month.</p> : <div className="row" style={{ gap: 6 }}>{m.perfect.slice(0, 20).map((p) => <Pill key={p.id} tone="ok" icon="check">{p.name}</Pill>)}</div>}</div>
      </div>
    </>
  );
}
