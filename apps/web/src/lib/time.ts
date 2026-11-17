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

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-ZA', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const fmtDay = (isoDate: string) => new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-ZA', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "08:00 – 16:00", or "08:00 – until ended" while an open-ended session has not been ended yet. */
export const sessionWindow = (s: { starts_at: string; ends_at: string; open_ended?: boolean; closed_at?: string | null }) =>
  `${fmtTime(s.starts_at)} – ${s.open_ended && !s.closed_at ? 'until ended' : fmtTime(s.ends_at)}`;
