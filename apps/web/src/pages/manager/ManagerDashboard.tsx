import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useLoad';
import { ErrorBanner, Loading, Page } from '../../components/ui';

async function count(q: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await q; if (error) throw new Error('Could not load the dashboard.'); return count ?? 0;
}

export default function ManagerDashboard() {
  const { data, error, loading } = useLoad(async () => {
    const [leave, issues, unverified] = await Promise.all([
      count(supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      count(supabase.from('issues').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress'])),
      count(supabase.from('attendance').select('id, sessions!inner(ends_at)', { count: 'exact', head: true }).is('facilitator_verified_at', null).lt('sessions.ends_at', new Date().toISOString())),
    ]);
    return { leave, issues, unverified };
  }, []);
  if (loading && !data) return <Loading />;
  const Tile = ({ n, label, to }: { n: number; label: string; to: string }) => (
    <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}><div className="card"><div style={{ fontSize: 34, fontWeight: 800 }}>{n}</div><div>{label}</div></div></Link>);
  return (
    <Page title="Dashboard" sub="What is waiting for you.">
      <ErrorBanner msg={error} />
      <div className="grid3">
        <Tile n={data?.unverified ?? 0} label="Attendance records waiting for facilitator verification" to="/manager/signoff" />
        <Tile n={data?.leave ?? 0} label="Leave requests to decide" to="/manager/leave" />
        <Tile n={data?.issues ?? 0} label="Open issues" to="/manager/issues" />
      </div>
    </Page>
  );
}
