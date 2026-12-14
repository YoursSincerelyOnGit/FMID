import { useMemo } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLoad } from '../../lib/useLoad';
import { query } from '../../lib/api/rpc';
import { monthRange, saToday } from '../../lib/time';
import type { Cohort } from '../../lib/models';
import { CohortList } from '../../components/register/CohortList';
import { PeriodFilter } from '../../components/register/PeriodFilter';
import { RegisterPanel } from '../../components/register/RegisterPanel';
import { ApprovalsPanel } from '../../components/register/ApprovalsPanel';
import { SignoffPanel } from '../../components/register/SignoffPanel';
import { ErrorBanner, Loading, Page, TabPanel, Tabs } from '../../components/ui';

type TabId = 'register' | 'approvals' | 'signoff';

/**
 * /register            step 1: the list of cohorts (no dropdown)
 * /register/:cohortId  step 2: Register, Approvals and Sign-off for that cohort. Cohort, tab and dates live in the URL,
 *                      so dashboard tiles can deep-link, e.g. /register/<id>?tab=approvals
 * DEDAT sees the Register tab only (read-only).
 */
export default function CohortRegister() {
  const { cohortId } = useParams();
  const { profile } = useAuth();
  if (profile?.role === 'facilitator') return <Navigate to="/facilitator?tab=register" replace />;   // facilitators have the Register inside Sessions
  return cohortId ? <CohortDetail cohortId={cohortId} /> : (
    <Page title="Register" sub="Choose a cohort to see its register, approve records and sign off a period."><CohortList /></Page>
  );
}

function CohortDetail({ cohortId }: { cohortId: string }) {
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const canAct = profile?.role === 'manager' || profile?.role === 'admin';
  const month = useMemo(() => monthRange(saToday()), []);
  const from = params.get('from') ?? month.first; const to = params.get('to') ?? month.last;
  const requested = params.get('tab') as TabId | null;
  const tab: TabId = canAct && (requested === 'approvals' || requested === 'signoff') ? requested : 'register';
  const patch = (p: Record<string, string>) => { const next = new URLSearchParams(params); for (const [k, v] of Object.entries(p)) next.set(k, v); setParams(next, { replace: true }); };
  const cohort = useLoad(() => query<Cohort>(supabase.from('cohorts').select('*').eq('id', cohortId).single()), [cohortId]);
  // a badge on the Approvals tab: how many records are waiting in this period
  const pending = useLoad(async () => {
    if (!canAct) return 0;
    const rows = await query<{ id: string }[]>(supabase.from('attendance').select('id, sessions!inner(cohort_id, ends_at)').is('facilitator_verified_at', null).eq('sessions.cohort_id', cohortId).lt('sessions.ends_at', new Date().toISOString()));
    return rows.length;
  }, [cohortId, canAct]);
  const name = cohort.data?.name ?? '';

  if (cohort.loading && !cohort.data) return <Loading />;
  return (
    <Page title={name || 'Register'} sub={cohort.data ? `${cohort.data.starts_on ?? '?'} → ${cohort.data.ends_on ?? '?'}` : undefined}
      actions={<Link to="/register" className="btn">← All cohorts</Link>}>
      <ErrorBanner msg={cohort.error} />
      <PeriodFilter from={from} to={to} onChange={(f, t) => patch({ from: f, to: t })} />
      {canAct && <Tabs label="Cohort sections" value={tab} onChange={(t) => patch({ tab: t })} tabs={[
        { id: 'register', label: 'Register' }, { id: 'approvals', label: 'Approvals', badge: pending.data ?? 0 }, { id: 'signoff', label: 'Sign-off' }]} />}
      {tab === 'register' && <TabPanel id="register"><RegisterPanel cohortId={cohortId} cohortName={name} from={from} to={to} linkLearners={profile?.role !== 'facilitator'} /></TabPanel>}
      {tab === 'approvals' && <TabPanel id="approvals"><ApprovalsPanel cohortId={cohortId} from={from} to={to} onChanged={pending.reload} /></TabPanel>}
      {tab === 'signoff' && <TabPanel id="signoff"><SignoffPanel cohortId={cohortId} from={from} to={to} onChanged={pending.reload} /></TabPanel>}
    </Page>
  );
}
