import { useEffect, useState, type SyntheticEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useAction, useLoad } from '../../lib/useLoad';
import { useAutoRefresh, useNow } from '../../lib/useNow';
import { rpc } from '../../lib/api/rpc';
import { addDays, dateOf, monthRange, saToday, sessionPhase } from '../../lib/time';
import { ACTIVITY, type ActivityType } from '../../lib/models';
import { loadFacilitatorSessions, sessionStat } from '../../lib/facilitatorData';
import { pct } from '../../lib/metrics';
import { SessionsList } from '../../components/facilitator/SessionsList';
import { ScheduleForm } from '../../components/facilitator/ScheduleForm';
import { InsightsPanel } from '../../components/facilitator/InsightsPanel';
import { RegisterPanel } from '../../components/register/RegisterPanel';
import { PeriodFilter } from '../../components/register/PeriodFilter';
import { WeekPlan } from '../../components/WeekPlan';
import { LocationPicker } from '../../components/LocationPicker';
import { ErrorBanner, Field, Loading, Modal, OkBanner, Page, Stat, TabPanel, Tabs } from '../../components/ui';

type TabId = 'today' | 'schedule' | 'register' | 'insights';
const TAB_IDS: TabId[] = ['today', 'schedule', 'register', 'insights'];

/**
 * The facilitator's single page: sessions, scheduling, the register and insights. The tab lives in the URL (?tab=)
 * so a link or a refresh lands in the same place. The old /facilitator/schedule and /register links redirect here.
 */
export default function FacilitatorSessions() {
  const { profile } = useAuth();
  const today = saToday();
  const [params, setParams] = useSearchParams();
  const tab: TabId = TAB_IDS.includes(params.get('tab') as TabId) ? (params.get('tab') as TabId) : 'today';
  const setTab = (t: TabId) => setParams(t === 'today' ? {} : { tab: t }, { replace: true });

  const { data, error, loading, reload } = useLoad(() => loadFacilitatorSessions(profile!.id, today), [profile?.id]);
  const act = useAction();
  const now = useNow();
  useAutoRefresh(reload);

  // drop-in (live) session
  const [dropIn, setDropIn] = useState(false);
  const [live, setLive] = useState({ cohort: '', location: '', title: '', activity: 'other' as ActivityType, minutes: '' as number | '' });
  const startLive = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    await rpc('start_live_session', { p_cohort: live.cohort, p_location: live.location, p_title: live.title, p_activity: live.activity, p_minutes: live.minutes === '' ? null : live.minutes });
    setLive({ ...live, title: '' }); setDropIn(false); setTab('today'); reload();
  }, 'Drop-in session started.'); };

  // register / insights cohort and register period
  const [regCohort, setRegCohort] = useState(''); const m = monthRange(today);
  const [range, setRange] = useState({ from: m.first, to: m.last });
  const [insCohort, setInsCohort] = useState<'all' | string>('all');
  useEffect(() => { if (!regCohort && data?.cohorts.length) setRegCohort(data.cohorts[0].id); }, [data, regCohort]);

  if (loading && !data) return <Loading />;
  const sessions = data?.sessions ?? [];
  const todays = sessions.filter((s) => dateOf(s.starts_at) === today);
  const openNow = sessions.filter((s) => sessionPhase(s, now) === 'open');
  const here = openNow.reduce((n, s) => n + sessionStat(data!, s).here, 0);
  const expected = openNow.reduce((n, s) => n + sessionStat(data!, s).expected, 0);
  const waiting = data ? sessions.reduce((n, s) => n + sessionStat(data, s).pending, 0) : 0;
  // this week's rate: sessions that ended in the last 7 days. (present + late) / (expected - on leave), the rule in lib/metrics.ts
  const weekDone = sessions.filter((s) => sessionPhase(s, now) === 'ended' && dateOf(s.starts_at) >= addDays(today, -6));
  const wkHere = weekDone.reduce((n, s) => n + sessionStat(data!, s).here, 0);
  const wkExp = weekDone.reduce((n, s) => { const st = sessionStat(data!, s); return n + Math.max(0, st.expected - st.onLeave); }, 0);
  const cohorts = data?.cohorts ?? [];
  const regName = cohorts.find((c) => c.id === regCohort)?.name ?? '';

  const CohortChips = ({ value, onChange, all }: { value: string; onChange: (v: string) => void; all?: boolean }) => cohorts.length < 2 && !all ? null : (
    <div className="chipbar" role="group" aria-label="Cohort">
      {all && cohorts.length > 1 && <button type="button" className={`chip${value === 'all' ? ' on' : ''}`} onClick={() => onChange('all')}>All my cohorts</button>}
      {cohorts.map((c) => <button key={c.id} type="button" className={`chip${value === c.id ? ' on' : ''}`} onClick={() => onChange(c.id)}>{c.name}</button>)}
    </div>);

  return (
    <Page title="Sessions" sub="Learners who check in at the venue are recorded automatically. You only review learners who ask to be marked present from somewhere else."
      actions={<button className="btn primary" onClick={() => { act.setError(null); setDropIn(true); }}>Start drop-in session</button>}>
      <ErrorBanner msg={error ?? (dropIn ? null : act.error)} /><OkBanner msg={act.ok} />
      <div className="statstrip">
        <Stat n={openNow.length ? `${here} / ${expected}` : '0'} label={openNow.length ? `Live now: checked in / expected (${openNow.length} session${openNow.length > 1 ? 's' : ''})` : 'Nothing live right now'} tone={openNow.length ? 'ok' : undefined} />
        <Stat n={todays.length} label="Sessions today" />
        <Stat n={waiting} label="Records waiting for your approval" tone={waiting ? 'warn' : undefined} />
        <Stat n={wkExp ? pct(wkHere / wkExp) : '–'} label="Attendance rate, last 7 days" />
      </div>
      <Tabs label="Sessions sections" value={tab} onChange={setTab} tabs={[
        { id: 'today', label: 'Today and upcoming' }, { id: 'schedule', label: 'Schedule' }, { id: 'register', label: 'Register' }, { id: 'insights', label: 'Insights' }]} />

      {tab === 'today' && data && <TabPanel id="today"><WeekPlan cohortIds={cohorts.map((c) => c.id)} /><SessionsList data={data} reload={reload} act={act} /></TabPanel>}
      {tab === 'schedule' && <TabPanel id="schedule"><ScheduleForm cohorts={cohorts} onCreated={(n) => { act.setOk(`${n} session(s) scheduled.`); setTab('today'); reload(); }} /></TabPanel>}
      {tab === 'register' && <TabPanel id="register">
        <p className="sub">Learners down, days across. Same data DEDAT receives.</p>
        <CohortChips value={regCohort} onChange={setRegCohort} />
        <PeriodFilter from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        {regCohort ? <RegisterPanel cohortId={regCohort} cohortName={regName} from={range.from} to={range.to} linkLearners={false} /> : <p className="muted">You are not assigned to a cohort yet.</p>}
      </TabPanel>}
      {tab === 'insights' && <TabPanel id="insights">
        <p className="sub">How your cohorts are doing over the last 8 weeks. The rules behind each number are written down in one place (lib/metrics.ts).</p>
        <CohortChips value={insCohort} onChange={setInsCohort} all />
        <InsightsPanel cohorts={cohorts} cohortId={insCohort} />
      </TabPanel>}

      <Modal open={dropIn} onClose={() => setDropIn(false)} title="Start a drop-in (live) session">
        <ErrorBanner msg={act.error} />
        <form onSubmit={startLive} className="stack">
          <Field label="Cohort"><select required value={live.cohort} onChange={(e) => setLive({ ...live, cohort: e.target.value })}><option value="">Select…</option>{cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <LocationPicker required value={live.location} onChange={(id) => setLive({ ...live, location: id })} />
          <Field label="Activity"><select value={live.activity} onChange={(e) => setLive({ ...live, activity: e.target.value as ActivityType })}>{(Object.keys(ACTIVITY) as ActivityType[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label}</option>)}</select></Field>
          <Field label="Title"><input required value={live.title} onChange={(e) => setLive({ ...live, title: e.target.value })} placeholder="e.g. Extra support class" /></Field>
          <Field label="Length in minutes (optional)"><input type="number" min={15} max={600} placeholder="Blank = until I end it" value={live.minutes} onChange={(e) => setLive({ ...live, minutes: e.target.value === '' ? '' : Number(e.target.value) })} /></Field>
          <div><button className="btn primary" disabled={act.busy}>{act.busy ? 'Starting…' : 'Start now'}</button></div>
        </form>
      </Modal>
    </Page>
  );
}
