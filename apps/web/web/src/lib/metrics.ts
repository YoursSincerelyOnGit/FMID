import { ACTIVITY, type ActivityType, type RegisterRow } from './models';
import { addDays } from './time';

/**
 * THE definitions behind every number on the dashboards and Insights tabs. Change a rule here and every panel agrees.
 * Confirm the attendance-rate rule with DEDAT before you quote these numbers to them.
 *
 *  Counted row ......... one learner in one session, on a day up to and including today, where the learner was NOT on leave.
 *                        A row with no record on a day BEFORE today counts as absent (the database records those as
 *                        absent at sign-off). A row with no record TODAY is not counted yet: the session may still be running.
 *  Attendance rate ..... (present + late) / counted rows.
 *  Punctuality ......... late / (present + late).
 *  Needs attention ..... a learner with NEEDS_ATTENTION.absences or more absences in the last 14 days,
 *                        or an attendance rate under NEEDS_ATTENTION.rate over the last 30 days.
 *  Perfect attendance .. this month, at least one counted row and no absence and no late.
 */
export const NEEDS_ATTENTION = { absences: 3, rate: 0.8, absenceWindowDays: 14, rateWindowDays: 30 } as const;

export type Row = RegisterRow;
const isAbsent = (r: Row, today: string) => r.status === 'absent' || (r.status === null && r.session_date < today);
export const isAttended = (r: Row) => r.status === 'present' || r.status === 'late';
export const isCounted = (r: Row, today: string) => {
  if (r.session_date > today || r.status === 'on_leave') return false;
  return r.status !== null || r.session_date < today;
};
export const counted = (rows: Row[], today: string) => rows.filter((r) => isCounted(r, today));

export const rate = (rows: Row[], today: string): number | null => {
  const c = counted(rows, today);
  return c.length ? c.filter(isAttended).length / c.length : null;
};
export const punctuality = (rows: Row[], today: string): number | null => {
  const a = counted(rows, today).filter(isAttended);
  return a.length ? a.filter((r) => r.status === 'late').length / a.length : null;
};
export const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

export const between = (rows: Row[], from: string, to: string) => rows.filter((r) => r.session_date >= from && r.session_date <= to);
export const weekday = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`).getUTCDay();   // 0 = Sunday
export const mondayOf = (isoDate: string) => { const d = weekday(isoDate); return addDays(isoDate, d === 0 ? -6 : 1 - d); };

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export const absencesByWeekday = (rows: Row[], today: string): number[] => {
  const out = [0, 0, 0, 0, 0];
  for (const r of counted(rows, today)) { const w = weekday(r.session_date); if (w >= 1 && w <= 5 && isAbsent(r, today)) out[w - 1]++; }
  return out;
};

export const rateByActivity = (rows: Row[], today: string) =>
  (Object.keys(ACTIVITY) as ActivityType[]).map((k) => {
    const sub = rows.filter((r) => r.activity_type === k);
    return { type: k, rate: rate(sub, today), n: counted(sub, today).length };
  }).filter((x) => x.n > 0);

/** One point per Monday-to-Sunday week, oldest first. */
export const weeklyRates = (rows: Row[], today: string, weeks = 8) => {
  const thisMonday = mondayOf(today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(thisMonday, -7 * (weeks - 1 - i));
    const sub = between(rows, start, addDays(start, 6));
    return { start, rate: rate(sub, today), n: counted(sub, today).length };
  });
};

/** How the attended rows were recorded: GPS, evidence the learner sent, or marked by hand. */
export const checkInMix = (rows: Row[]) => {
  const mix = { gps: 0, evidence: 0, manual: 0 };
  for (const r of rows.filter(isAttended)) {
    const m = r.verification_method_used;
    if (m === 'geofence' || m === 'placement_site') mix.gps++; else if (m === 'evidence') mix.evidence++; else mix.manual++;
  }
  return mix;
};

export type Attention = { id: string; name: string; absences: number; rate: number | null; reason: string };
export const learnersNeedingAttention = (rows: Row[], today: string): Attention[] => {
  const recent = between(rows, addDays(today, -(NEEDS_ATTENTION.absenceWindowDays - 1)), today);
  const month = between(rows, addDays(today, -(NEEDS_ATTENTION.rateWindowDays - 1)), today);
  const out: Attention[] = [];
  for (const id of new Set(rows.map((r) => r.learner_id))) {
    const mine = rows.filter((r) => r.learner_id === id);
    const absences = counted(recent.filter((r) => r.learner_id === id), today).filter((r) => isAbsent(r, today)).length;
    const lr = rate(month.filter((r) => r.learner_id === id), today);
    const why = [absences >= NEEDS_ATTENTION.absences ? `${absences} absences in ${NEEDS_ATTENTION.absenceWindowDays} days` : '',
      lr !== null && lr < NEEDS_ATTENTION.rate ? `${pct(lr)} attendance` : ''].filter(Boolean).join(' · ');
    if (why) out.push({ id, name: mine[0]?.full_name ?? 'Unknown', absences, rate: lr, reason: why });
  }
  return out.sort((a, b) => b.absences - a.absences || (a.rate ?? 1) - (b.rate ?? 1));
};

export const perfectAttendance = (rows: Row[], today: string, monthStart: string) => {
  const month = counted(between(rows, monthStart, today), today);
  const names = new Map<string, string>();
  const bad = new Set<string>();
  for (const r of month) { names.set(r.learner_id, r.full_name ?? 'Unknown'); if (r.status !== 'present') bad.add(r.learner_id); }
  return [...names].filter(([id]) => !bad.has(id)).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
};

/** Records a learner sent from outside the venue that nobody has approved yet, and how long the oldest has waited. */
export const approvalBacklog = (pending: { marked_at: string }[], now = Date.now()) => ({
  count: pending.length,
  oldestDays: pending.length ? Math.floor((now - Math.min(...pending.map((p) => new Date(p.marked_at).getTime()))) / 86_400_000) : 0,
});

/** Tiny inline-SVG line for a series of 0..1 values (null = no data). No chart library. */
export const sparkPath = (values: (number | null)[], w = 240, h = 64, pad = 6) => {
  const pts = values.map((v, i) => (v === null ? null : [pad + (i * (w - 2 * pad)) / Math.max(1, values.length - 1), pad + (1 - v) * (h - 2 * pad)] as const));
  let d = ''; let pen = false;
  for (const p of pts) { if (!p) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)} `; pen = true; }
  return { d: d.trim(), points: pts };
};
