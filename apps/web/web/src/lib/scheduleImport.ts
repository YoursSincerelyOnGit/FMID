import type { Worksheet, Cell } from 'exceljs';
import type { ActivityType, VerificationMethod } from './models';

/**
 * Reads the official schedule workbook ("V14 AI Software Dev ... CoC") and turns it into one planned session per working day.
 * Layout it expects (found by header text, not fixed cell addresses, so a re-numbered version still works):
 *   a header row with WEEK | DATE | MODULE DESCRIPTION | MONDAY..FRIDAY | DAYS | VENUE, then a delivery column and a facilitator column
 *   one row per week; DATE is text "dd/mm/yyyy to dd/mm/yyyy"; weekday cells hold that day's activity text; some cells are merged.
 */
export type PlanWeek = { week_no: number; starts_on: string; ends_on: string; module: string; delivery: string; venue: string; facilitator: string };
export type PlanDay = {
  date: string; week: number; text: string; venue: string; facilitator: string;
  kind: 'session' | 'skip'; skipReason?: string; nationalHoliday?: boolean;
  activity: ActivityType; method: VerificationMethod; title: string; classified: boolean;
};
export type ParsedSchedule = { intake: string; groupName: string; weeks: PlanWeek[]; days: PlanDay[]; warnings: string[] };

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDay = (s: string) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return iso(d); };
const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();   // 0 Sunday .. 6 Saturday
const dmy = (t: string) => { const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t); return m ? `${m[3]}-${pad(+m[2])}-${pad(+m[1])}` : null; };

/** Text of a cell; for a merged range, the value of its top-left cell. */
export function cellText(c: Cell): string {
  const t = c.isMerged ? c.master : c;
  let v: unknown = t.value;
  if (v && typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: string; hyperlink?: string };
    if (o.richText) v = o.richText.map((r) => r.text).join('');
    else if (o.result !== undefined) v = o.result;
    else if (v instanceof Date) v = iso(v);
    else if (o.text) v = o.text;
  }
  return v == null ? '' : String(v).replace(/\s+/g, ' ').trim();
}

/** Decide what a day's cell means. Order matters: the first rule that matches wins. */
export function classify(text: string, venue: string): Pick<PlanDay, 'kind' | 'skipReason' | 'nationalHoliday' | 'activity' | 'method' | 'title' | 'classified'> {
  const t = text.trim(); const virtual = /virtual|self[- ]?paced/i.test(venue);
  const base = { kind: 'session' as const, classified: true };
  if (!t) return { ...base, kind: 'skip', skipReason: 'Empty day', activity: 'other', method: 'manual', title: '' };
  if (/public holiday/i.test(t)) return { ...base, kind: 'skip', skipReason: t, nationalHoliday: !/per ms schedule/i.test(t), activity: 'other', method: 'manual', title: '' };
  if (/december leave/i.test(t)) return { ...base, kind: 'skip', skipReason: 'December leave period', activity: 'other', method: 'manual', title: '' };
  if (/\bexam\b/i.test(t)) return { ...base, activity: 'other', method: 'geofence', title: t };                                   // GPS at the exam centre
  if (/^workplace\b/i.test(t)) return { ...base, activity: 'wil', method: 'placement_site', title: 'Work Integrated Learning (WIL)' }; // each learner at their own host site
  if (/\bMS-|AI-?3016|AI-?103|C4014|microsoft/i.test(t)) return { ...base, activity: 'microsoft', method: virtual ? 'manual' : 'geofence', title: t };
  if (/practical|formative|\bPM\b|mathematics|build a simple ai|assignment|eisa|evidence run|problem definition/i.test(t)) return { ...base, activity: 'pm', method: virtual ? 'manual' : 'evidence', title: t };
  if (/-KM-|knowledge module/i.test(t)) return { ...base, activity: 'km', method: virtual ? 'manual' : 'geofence', title: t };
  if (/onboarding|induction/i.test(t)) return { ...base, activity: 'other', method: 'geofence', title: t };
  return { ...base, classified: false, activity: 'other', method: virtual ? 'manual' : 'geofence', title: t };   // unknown text: kept, flagged for the admin
}

export function parseScheduleSheet(ws: Worksheet): ParsedSchedule {
  const warnings: string[] = [];
  // ---- find the header row (the one that says WEEK ... MONDAY) ----
  let header = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 40) && !header; r++) if (/^week$/i.test(cellText(ws.getRow(r).getCell(1))) && /monday/i.test(ws.getRow(r).values?.toString() ?? '')) header = r;
  if (!header) throw new Error('This does not look like the schedule workbook: no header row with WEEK and MONDAY was found.');
  const col: Record<string, number> = {};
  ws.getRow(header).eachCell({ includeEmpty: false }, (c, n) => { const k = cellText(c).toLowerCase(); if (k) col[k] = n; });
  const dayCols = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((d) => col[d]);
  if (dayCols.some((c) => !c) || !col.date || !col.venue) throw new Error('The header row is missing a DATE, VENUE or weekday column.');
  const deliveryCol = col.venue + 1;
  let facCol = col.venue + 2;
  ws.getRow(header - 1).eachCell({ includeEmpty: false }, (c, n) => { if (/facilitator/i.test(cellText(c))) facCol = n; });

  const first = ws.getRow(1); const second = ws.getRow(2);
  const intake = cellText(first.getCell(1)); const groupName = cellText(second.getCell(1)).replace(/^group name:\s*/i, '');

  const weeks: PlanWeek[] = []; const days: PlanDay[] = [];
  for (let r = header + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const wk = Number(cellText(row.getCell(1)));
    const range = cellText(row.getCell(col.date));
    if (!Number.isInteger(wk) || wk <= 0 || !/to/i.test(range)) { if (weeks.length && !cellText(row.getCell(1))) { if (r > header + 3) break; } continue; }
    const [a, b] = range.split(/\s+to\s+/i); const start = dmy(a ?? ''); const end = dmy(b ?? '');
    if (!start || !end || end < start) { warnings.push(`Week ${wk}: the date "${range}" could not be read, so the week was skipped.`); continue; }
    const venue = cellText(row.getCell(col.venue)); const delivery = cellText(row.getCell(deliveryCol)); const facilitator = cellText(row.getCell(facCol));
    weeks.push({ week_no: wk, starts_on: start, ends_on: end, module: cellText(row.getCell(col['module description'] ?? 3)), delivery, venue,
      facilitator: /leave period/i.test(facilitator) ? '' : facilitator });
    // one planned day for each weekday inside the date range; a range of two calendar weeks (week 2) reuses Monday to Friday
    for (let d = start; d <= end; d = addDay(d)) {
      const w = dow(d); if (w < 1 || w > 5) continue;
      const text = cellText(row.getCell(dayCols[w - 1]));
      days.push({ date: d, week: wk, text, venue, facilitator: /leave period/i.test(facilitator) ? '' : facilitator, ...classify(text, venue) });
    }
  }
  if (!weeks.length) throw new Error('No weeks were found under the header row.');
  for (const d of days) if (d.kind === 'session' && !d.classified) warnings.push(`${d.date}: could not tell what "${d.text.slice(0, 50)}" is, so it is marked Other. Check it in the preview.`);
  return { intake, groupName, weeks, days, warnings };
}

/** Browser entry point. exceljs is loaded only here, so nobody else downloads it. */
export async function parseScheduleFile(file: File): Promise<ParsedSchedule> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets.find((s) => s.rowCount > 10) ?? wb.worksheets[0];
  if (!ws) throw new Error('The workbook has no sheets.');
  return parseScheduleSheet(ws);
}
