/** South Africa has no daylight saving: SAST is always UTC+2. Everything "day-based" uses this zone. */
export const TZ = 'Africa/Johannesburg';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** 'YYYY-MM-DD' for an instant, in SAST. */
export const dateOf = (iso: string | Date) => dayFmt.format(typeof iso === 'string' ? new Date(iso) : iso);
export const saToday = () => dateOf(new Date());
export const addDays = (isoDate: string, n: number) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** UTC ISO instant for midnight (SAST) at the start of a 'YYYY-MM-DD' date. */
export const saStart = (isoDate: string) => new Date(`${isoDate}T00:00:00+02:00`).toISOString();
/** UTC ISO instant for a SAST date + 'HH:MM'. */
export const saTs = (isoDate: string, time: string) => new Date(`${isoDate}T${time}:00+02:00`).toISOString();
export const monthRange = (isoDate: string) => {
  const [y, m] = isoDate.split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { first, last };
};
export const isWeekend = (isoDate: string) => [0, 6].includes(new Date(`${isoDate}T00:00:00Z`).getUTCDay());

const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 'HH:MM' (24h, SAST) for an instant; the format a <input type="time"> expects. */
export const timeOf = (iso: string | Date) => timeFmt.format(typeof iso === 'string' ? new Date(iso) : iso);

export type Phase = 'scheduled' | 'open' | 'ended';
/**
 * What a session is doing RIGHT NOW. Never trusts is_active on its own: check-in stops at the end time even if the
 * database job that flips is_active has not run yet, so a finished session can never look open.
 */
export const sessionPhase = (s: { starts_at: string; ends_at: string; is_active: boolean; closed_at?: string | null }, now = Date.now()): Phase => {
  if (now >= new Date(s.ends_at).getTime() || (!!s.closed_at && !s.is_active)) return 'ended';
  if (s.is_active && now >= new Date(s.starts_at).getTime() - 5 * 60_000) return 'open';
  return 'scheduled';
};

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-ZA', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const fmtDay = (isoDate: string) => new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-ZA', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "08:00 – 16:00", or "08:00 – until ended" while an open-ended session has not been ended yet. */
export const sessionWindow = (s: { starts_at: string; ends_at: string; open_ended?: boolean; closed_at?: string | null }) =>
  `${fmtTime(s.starts_at)} – ${s.open_ended && !s.closed_at ? 'until ended' : fmtTime(s.ends_at)}`;
