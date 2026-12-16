import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { addDays, fmtTime, saStart, saToday, sessionPhase } from '../../lib/time';
import { Empty, ErrorBanner, Loading, Page, Pill } from '../../components/ui';

async function count(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await q; if (error) throw new Error('Could not load dashboard total.'); return count ?? 0;
}

type DashboardSession = {
  id: string; title: string; starts_at: string; ends_at: string; is_active: boolean; closed_at: string | null;
  cohorts: { name: string } | null;
};

export default function ManagerDashboard() {
  const today = saToday();
  const { data, error, loading, reload } = useLoad(async () => {
    const [leave, issues, unverified, sessions] = await Promise.allSettled([
      count(supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      count(supabase.from('issues').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress'])),
      count(supabase.from('attendance').select('id, sessions!inner(ends_at)', { count: 'exact', head: true }).is('facilitator_verified_at', null).lt('sessions.ends_at', new Date().toISOString())),
      query<DashboardSession[]>(supabase.from('sessions').select('id, title, starts_at, ends_at, is_active, closed_at, cohorts(name)')
        .gte('starts_at', saStart(today)).lt('starts_at', saStart(addDays(today, 1))).order('starts_at')),
    ] as const);
    const failed = [leave, issues, unverified, sessions].some((result) => result.status === 'rejected');
    return { leave, issues, unverified, sessions, failed };
  }, [today]);
  const metrics = [
    { result: data?.unverified, label: 'Attendance records awaiting verification', to: '/manager/signoff' },
    { result: data?.leave, label: 'Pending leave requests', to: '/manager/leave' },
    { result: data?.issues, label: 'Open issues', to: '/manager/issues' },
  ];
  return (
    <Page title="Dashboard" actions={(error || data?.failed) && <button className="btn" disabled={loading} onClick={reload}>Retry</button>}>
      <ErrorBanner msg={error ?? (data?.failed ? 'Some dashboard information is unavailable.' : null)} />
      {loading && !data ? <Loading what="Loading dashboard…" /> : <>
        <div className="grid3">{metrics.map(({ result, label, to }) => (
          <Link key={to} to={to} className="card dashboard-tile"><strong>{result?.status === 'fulfilled' ? result.value : 'Unavailable'}</strong><span>{label}</span></Link>
        ))}</div>
        <h2>Today’s sessions</h2>
        {data?.sessions.status === 'fulfilled' && (data.sessions.value.length ? (
          <div className="tablewrap"><table>
            <thead><tr><th>Start</th><th>Session</th><th>Cohort</th><th>Status</th></tr></thead>
            <tbody>{data.sessions.value.map((session) => {
              const phase = sessionPhase(session);
              return <tr key={session.id}><td>{fmtTime(session.starts_at)}</td><td><Link to={`/sessions/${session.id}`}>{session.title}</Link></td>
                <td>{session.cohorts?.name}</td><td><Pill tone={phase === 'open' ? 'ok' : 'neutral'}>{phase === 'open' ? 'Check-in open' : phase === 'ended' ? 'Ended' : 'Scheduled'}</Pill></td></tr>;
            })}</tbody>
          </table></div>
        ) : <Empty icon="calendar">No sessions scheduled for today.</Empty>)}
      </>}
    </Page>
  );
}
