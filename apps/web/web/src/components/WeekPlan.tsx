import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useLoad';
import { query } from '../lib/api/rpc';
import { fmtDay, saToday } from '../lib/time';
import { Icon } from './Icon';

export type PlanWeekRow = { cohort_id: string; week_no: number; starts_on: string; ends_on: string; module: string | null; delivery: string | null; venue: string | null; facilitator: string | null; cohorts?: { name: string } | null };

/**
 * "This week" announcement from the official schedule an admin uploaded (Cohorts → Upload schedule).
 * Shows nothing when no schedule has been uploaded, so pages look the same as before until an admin uses it.
 */
export function WeekPlan({ cohortIds, showCohort }: { cohortIds: string[]; showCohort?: boolean }) {
  const today = saToday();
  const { data } = useLoad(async () => {
    if (!cohortIds.length) return [] as PlanWeekRow[];
    // a week that has started and not finished, plus the next one so people can look ahead
    return query<PlanWeekRow[]>(supabase.from('schedule_weeks').select('cohort_id, week_no, starts_on, ends_on, module, delivery, venue, facilitator, cohorts(name)')
      .in('cohort_id', cohortIds).gte('ends_on', today).order('starts_on').limit(cohortIds.length * 2)).catch(() => [] as PlanWeekRow[]);
  }, [cohortIds.join(',')]);
  const rows = data ?? [];
  if (!rows.length) return null;
  const byCohort = cohortIds.map((id) => rows.filter((r) => r.cohort_id === id)).filter((r) => r.length);
  return (
    <>
      {byCohort.map((list) => {
        const cur = list.find((r) => r.starts_on <= today) ?? list[0]; const next = list.find((r) => r.starts_on > cur.ends_on);
        const isNow = cur.starts_on <= today;
        return (
          <div key={cur.cohort_id} className="card" style={{ borderLeft: '5px solid var(--indigo)' }}>
            <div className="row" style={{ gap: 8 }}><Icon name="info" size={18} /><strong>{isNow ? 'This week' : 'Coming up'}{showCohort && cur.cohorts?.name ? ` · ${cur.cohorts.name}` : ''}</strong><span className="muted">Week {cur.week_no} · {fmtDay(cur.starts_on)} – {fmtDay(cur.ends_on)}</span></div>
            <p style={{ margin: '6px 0 0' }}>{(cur.module ?? '').trim() || 'Scheduled training'}{cur.delivery ? ` · ${cur.delivery}` : ''}{cur.venue ? ` · ${cur.venue}` : ''}{cur.facilitator ? ` · with ${cur.facilitator}` : ''}</p>
            {next && <p className="muted" style={{ margin: '4px 0 0' }}>Next: week {next.week_no}, {(next.module ?? '').trim() || 'scheduled training'} ({fmtDay(next.starts_on)})</p>}
          </div>);
      })}
    </>
  );
}
