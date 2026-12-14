import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAction, useLoad } from '../lib/useLoad';
import { query, rpc } from '../lib/api/rpc';
import { parseScheduleFile, type ParsedSchedule, type PlanDay } from '../lib/scheduleImport';
import { fmtDay, saToday, saTs } from '../lib/time';
import { ACTIVITY, METHOD_LABEL, type ActivityType, type Cohort } from '../lib/models';
import { LocationPicker } from './LocationPicker';
import { ActivityBadge, ErrorBanner, Field, Modal, OkBanner } from './ui';

type Staff = { id: string; full_name: string | null; role: string };
type Override = { include?: boolean; start?: string; end?: string };
const CHUNK = 200;   // the database function takes at most 200 sessions per call
const isVirtual = (venue: string) => /virtual|self[- ]?paced/i.test(venue);
const NONE = '(none named)';

/**
 * Admin: upload the official schedule workbook for a cohort. Shows a preview with warnings, then creates the real sessions
 * (with the right facilitator on each) and stores the weekly plan that appears as "This week" on the Sessions and Today pages.
 * A newer upload replaces only future sessions of the earlier import that have no attendance and are not signed off.
 */
export function ScheduleImport({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  return (<>
    <button className="btn" onClick={() => setOpen(true)}>Upload schedule</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Upload schedule" wide>{open && <Wizard onClose={() => setOpen(false)} onDone={onDone} />}</Modal>
  </>);
}

function Wizard({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  const today = saToday();
  const ref = useLoad(async () => {
    const [cohorts, staff, links, holidays] = await Promise.all([
      query<Cohort[]>(supabase.from('cohorts').select('*').order('name')),
      query<Staff[]>(supabase.from('profiles').select('id, full_name, role').in('role', ['facilitator', 'admin']).eq('is_active', true).order('full_name')),
      query<{ cohort_id: string; facilitator_id: string }[]>(supabase.from('cohort_facilitators').select('cohort_id, facilitator_id')),
      query<{ holiday_on: string }[]>(supabase.from('public_holidays').select('holiday_on')),
    ]);
    return { cohorts, staff, links, holidays: new Set(holidays.map((h) => h.holiday_on)) };
  }, []);
  const act = useAction();
  const [cohortId, setCohortId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedSchedule | null>(null);
  const [parsing, setParsing] = useState(false);
  const [times, setTimes] = useState<Record<ActivityType, { start: string; end: string }>>(
    Object.fromEntries((Object.keys(ACTIVITY) as ActivityType[]).map((k) => [k, { start: '08:00', end: '16:00' }])) as Record<ActivityType, { start: string; end: string }>);
  const [includePast, setIncludePast] = useState(false);
  const [includeWil, setIncludeWil] = useState(true);
  const [virtualMethod, setVirtualMethod] = useState<'manual' | 'evidence'>('manual');
  const [venueMap, setVenueMap] = useState<Record<string, string>>({});
  const [facMap, setFacMap] = useState<Record<string, string>>({});
  const [overrides, setOverrides] = useState<Record<string, Override>>({});

  const cohort = ref.data?.cohorts.find((c) => c.id === cohortId);
  const sessionsAll = useMemo(() => (parsed?.days ?? []).filter((d) => d.kind === 'session'), [parsed]);
  const skipped = useMemo(() => (parsed?.days ?? []).filter((d) => d.kind === 'skip'), [parsed]);
  const venues = useMemo(() => [...new Set(sessionsAll.map((d) => d.venue))], [sessionsAll]);
  const facKeys = useMemo(() => [...new Set(sessionsAll.map((d) => d.facilitator || NONE))], [sessionsAll]);

  const choose = async (f: File | null) => {
    setFile(f); setParsed(null); setOverrides({}); setVenueMap({}); setFacMap({});
    if (!f) return;
    setParsing(true); act.setError(null);
    try {
      const p = await parseScheduleFile(f); setParsed(p);
      // pre-fill facilitators by first name (the file only has first names; "MS Facilitated" is an outside instructor, so the admin picks)
      const staff = ref.data?.staff ?? []; const guess: Record<string, string> = {};
      for (const k of new Set(p.days.filter((d) => d.kind === 'session').map((d) => d.facilitator || NONE))) {
        if (k === NONE || /^ms\b/i.test(k)) continue;
        const hit = staff.filter((s) => (s.full_name ?? '').toLowerCase().startsWith(k.toLowerCase()));
        if (hit.length === 1) guess[k] = hit[0].id;
      }
      setFacMap(guess);
    } catch (e) { act.setError(e instanceof Error ? e.message : 'Could not read that file.'); } finally { setParsing(false); }
  };

  const rowInclude = (d: PlanDay) => overrides[d.date]?.include ?? ((includePast || d.date >= today) && (includeWil || d.activity !== 'wil')
    && (!cohort?.starts_on || d.date >= cohort.starts_on) && (!cohort?.ends_on || d.date <= cohort.ends_on));
  const rowTime = (d: PlanDay) => ({ start: overrides[d.date]?.start ?? times[d.activity].start, end: overrides[d.date]?.end ?? times[d.activity].end });
  const setOv = (date: string, p: Override) => setOverrides((o) => ({ ...o, [date]: { ...o[date], ...p } }));
  const facOf = (d: PlanDay) => facMap[d.facilitator || NONE] ?? '';
  const nameOf = (id: string) => ref.data?.staff.find((s) => s.id === id)?.full_name ?? '';

  const warningsFor = (d: PlanDay) => {
    const w: string[] = [];
    if (!facOf(d)) w.push('Facilitator not matched');
    if (!venueMap[d.venue]) w.push('Venue not mapped');
    if (d.date < today) w.push('Date already passed');
    if (cohort?.starts_on && d.date < cohort.starts_on || cohort?.ends_on && d.date > cohort.ends_on) w.push("Outside the cohort's dates");
    if (ref.data?.holidays.has(d.date)) w.push('Public holiday in the system');
    if (!d.classified) w.push('Unrecognised text: set to Other');
    const t = rowTime(d); if (t.end <= t.start) w.push('End is not after start');
    return w;
  };
  const included = sessionsAll.filter(rowInclude);
  const blocking = included.some((d) => !facOf(d) || !venueMap[d.venue] || rowTime(d).end <= rowTime(d).start);
  const missingHolidays = [...new Set(skipped.filter((d) => d.nationalHoliday && !ref.data?.holidays.has(d.date)).map((d) => `${d.date} (${d.skipReason?.replace(/^public holiday:\s*/i, '')})`))];
  const facOutside = [...new Set(included.map(facOf).filter((id) => id && !ref.data?.links.some((l) => l.cohort_id === cohortId && l.facilitator_id === id)))].map(nameOf);
  const pastIncluded = included.filter((d) => d.date < today).length;

  const doImport = () => act.run(async () => {
    if (!cohortId || !parsed || !file) throw new Error('Choose a cohort and a file first.');
    const rows = included.map((d) => { const t = rowTime(d);
      const method = isVirtual(d.venue) && (d.method === 'manual' || d.method === 'evidence') ? virtualMethod : d.method;
      return { location_id: venueMap[d.venue], facilitator_id: facOf(d), title: d.title, activity_type: d.activity, verification_method: method,
        starts_at: saTs(d.date, t.start), ends_at: saTs(d.date, t.end) }; });
    let importId: string | null = null; let created = 0; let removed = 0; let skippedRows = 0;
    // the first call also replaces the earlier import and stores the weekly plan; later calls add to the same import
    for (let i = 0; i === 0 || i < rows.length; i += CHUNK) {
      const r: { import_id: string; created: number; removed: number; skipped: number } = await rpc('admin_import_schedule',
        { p_import: importId, p_cohort: cohortId, p_filename: file.name, p_weeks: importId ? null : parsed.weeks, p_rows: rows.slice(i, i + CHUNK) });
      importId = r.import_id; created += r.created; removed += r.removed; skippedRows += r.skipped;
    }
    act.setOk(`Schedule imported: ${created} session(s) created${removed ? `, ${removed} earlier session(s) replaced` : ''}${skippedRows ? `, ${skippedRows} already existed or were skipped` : ''}. The weekly plan now shows as "This week" on the Sessions and Today pages.`);
    setParsed(null); setFile(null); onDone?.();
  });

  return (
    <div className="stack">
      <ErrorBanner msg={ref.error ?? act.error} /><OkBanner msg={act.ok} />
      <p className="sub" style={{ margin: 0 }}>Upload the official schedule (.xlsx). You will see every session before anything is created. Re-uploading a newer version replaces only future sessions from the earlier upload that have no attendance and are not signed off.</p>
      <div className="grid2">
        <Field label="Cohort (you choose it; the file's own header is not used)"><select value={cohortId} onChange={(e) => setCohortId(e.target.value)}><option value="">Select…</option>{ref.data?.cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Schedule file"><input type="file" accept=".xlsx" onChange={(e) => choose(e.target.files?.[0] ?? null)} /></Field>
      </div>
      {parsing && <p className="muted">Reading the file…</p>}
      {parsed && (<>
        <div className="card" style={{ margin: 0 }}><b>{parsed.intake || file?.name}</b><div className="muted">{parsed.groupName ? `Group in the file: ${parsed.groupName}. ` : ''}{parsed.weeks.length} weeks · {sessionsAll.length} working days with activities · {skipped.length} holiday / leave days skipped</div>
          {cohort && parsed.groupName && <div className="muted">Importing into: <b>{cohort.name}</b>. Check that this is the right cohort.</div>}</div>

        <h3 style={{ margin: 0 }}>1. Default times</h3>
        <p className="muted" style={{ margin: 0 }}>The file has no times. Set a start and end for each activity type; you can edit any row below.</p>
        <div className="grid3">{(Object.keys(ACTIVITY) as ActivityType[]).filter((k) => sessionsAll.some((d) => d.activity === k)).map((k) => (
          <div key={k} className="row"><span style={{ minWidth: 90 }}><ActivityBadge type={k} /></span>
            <input type="time" aria-label={`${ACTIVITY[k].label} start`} value={times[k].start} onChange={(e) => setTimes({ ...times, [k]: { ...times[k], start: e.target.value } })} />
            <input type="time" aria-label={`${ACTIVITY[k].label} end`} value={times[k].end} onChange={(e) => setTimes({ ...times, [k]: { ...times[k], end: e.target.value } })} /></div>))}</div>

        <h3 style={{ margin: 0 }}>2. Venues and facilitators</h3>
        <div className="grid2">
          {venues.map((v) => <div key={v}><LocationPicker label={`Venue “${v}” is…${v.trim().toUpperCase().startsWith('WIL') ? ' (any site: each learner is checked against their own placement)' : ''}`} required value={venueMap[v] ?? ''} onChange={(id) => setVenueMap((m) => ({ ...m, [v]: id }))} /></div>)}
          {facKeys.map((k) => (
            <Field key={k} label={k === NONE ? 'Sessions with no facilitator named (WIL, self-paced, onboarding) are run by' : /^ms\b/i.test(k) ? `“${k}” is an outside instructor. Who owns these sessions?` : `“${k}” is`}>
              <select value={facMap[k] ?? ''} onChange={(e) => setFacMap((m) => ({ ...m, [k]: e.target.value }))}><option value="">Select…</option>
                {ref.data?.staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.role})</option>)}</select></Field>))}
        </div>
        <div className="row">
          <label className="row"><input type="checkbox" checked={includeWil} onChange={(e) => setIncludeWil(e.target.checked)} /> Create a session for every WIL day ({sessionsAll.filter((d) => d.activity === 'wil').length} days; each learner checks in at their host site)</label>
          <label className="row"><input type="checkbox" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} /> Include dates that have already passed</label>
          <label className="row">Virtual and self-paced days are verified by <select value={virtualMethod} onChange={(e) => setVirtualMethod(e.target.value as 'manual' | 'evidence')}><option value="manual">{METHOD_LABEL.manual}</option><option value="evidence">{METHOD_LABEL.evidence}</option></select></label>
        </div>
        {pastIncluded > 0 && <p className="muted" style={{ margin: 0 }}>Past sessions are recorded with every learner absent until you mark attendance, so only include them if you plan to fill the register in.</p>}
        {missingHolidays.length > 0 && <ErrorBanner msg={`Public holidays in the file that are not in the system's holiday list: ${missingHolidays.join(', ')}. The sessions on these days are skipped anyway; add them under the holiday list if they should also block scheduling elsewhere.`} />}
        {facOutside.length > 0 && <p className="muted" style={{ margin: 0 }}>Not assigned to this cohort yet: {facOutside.join(', ')}. They will only see these sessions after you assign them on this page.</p>}
        {parsed.warnings.length > 0 && <details><summary>{parsed.warnings.length} reading warning(s)</summary><ul>{parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}

        <h3 style={{ margin: 0 }}>3. Preview: {included.length} of {sessionsAll.length} sessions will be created</h3>
        <div className="tablewrap" style={{ maxHeight: 360, overflow: 'auto' }}><table>
          <thead><tr><th /><th>Date</th><th>Activity</th><th>Session</th><th>Venue</th><th>Facilitator</th><th>Start</th><th>End</th><th>Warnings</th></tr></thead>
          <tbody>{sessionsAll.map((d) => { const w = warningsFor(d); const t = rowTime(d); const on = rowInclude(d); return (
            <tr key={d.date} style={on ? undefined : { opacity: 0.5 }}>
              <td><input type="checkbox" aria-label={`Include ${d.date}`} checked={on} onChange={(e) => setOv(d.date, { include: e.target.checked })} /></td>
              <td>{fmtDay(d.date)}</td><td><ActivityBadge type={d.activity} /></td><td>{d.title.slice(0, 60)}</td><td>{d.venue}</td><td>{nameOf(facOf(d)) || '—'}</td>
              <td><input type="time" value={t.start} aria-label={`Start ${d.date}`} onChange={(e) => setOv(d.date, { start: e.target.value })} /></td>
              <td><input type="time" value={t.end} aria-label={`End ${d.date}`} onChange={(e) => setOv(d.date, { end: e.target.value })} /></td>
              <td className="muted">{w.join(' · ')}</td></tr>); })}</tbody></table></div>
        <details><summary>{skipped.length} skipped days (holidays and leave)</summary><ul>{skipped.map((d) => <li key={d.date}>{fmtDay(d.date)}: {d.skipReason}</li>)}</ul></details>

        {blocking && <p className="muted" style={{ margin: 0 }}>Choose a venue and a facilitator for every included row (and a valid time) before importing.</p>}
        <div className="row"><button className="btn primary" disabled={act.busy || blocking || !cohortId || included.length === 0} onClick={doImport}>{act.busy ? 'Importing…' : `Import ${included.length} session(s)`}</button>
          <button className="btn" onClick={onClose}>Close</button></div>
      </>)}
      {!parsed && act.ok && <div><button className="btn" onClick={onClose}>Close</button></div>}
    </div>
  );
}
