import { useState, type SyntheticEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useAction, useLoad } from '../../lib/useLoad';
import { query, uploadCover, write } from '../../lib/api/rpc';
import type { Cohort, CoursePage } from '../../lib/models';
import { Empty, ErrorBanner, Field, Loading, OkBanner, Page } from '../../components/ui';
import { ScheduleImport } from '../../components/ScheduleImport';
import { CoursePageEditor, draftFrom, draftToPatch, emptyDraft, type CourseDraft } from '../../components/CoursePageEditor';

type Fac = { id: string; full_name: string | null };
type Link = { cohort_id: string; facilitator_id: string };
type CohortRow = Cohort & Omit<CoursePage, 'name'>;

export default function AdminCohorts() {
  const { data, error, loading, reload } = useLoad(async () => {
    const [cohorts, facs, links, learners] = await Promise.all([
      query<CohortRow[]>(supabase.from('cohorts').select('*').order('name')),
      query<Fac[]>(supabase.from('profiles').select('id, full_name').eq('role', 'facilitator').eq('is_active', true).order('full_name')),
      query<Link[]>(supabase.from('cohort_facilitators').select('cohort_id, facilitator_id')),
      query<{ cohort_id: string | null }[]>(supabase.from('profiles').select('cohort_id').eq('role', 'learner').eq('is_active', true)),
    ]);
    return { cohorts, facs, links, learners };
  }, []);
  const act = useAction();
  const [f, setF] = useState({ name: '', starts_on: '', ends_on: '' });
  const [page, setPage] = useState<CourseDraft>(emptyDraft());
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<CourseDraft>(emptyDraft());

  const create = (e: SyntheticEvent) => { e.preventDefault(); act.run(async () => {
    const made = await query<{ id: string }>(supabase.from('cohorts')
      .insert({ name: f.name, starts_on: f.starts_on || null, ends_on: f.ends_on || null, ...draftToPatch(page) }).select('id').single());
    if (page.coverFile) {
      const path = await uploadCover(made.id, page.coverFile);
      await write(supabase.from('cohorts').update({ cover_path: path }).eq('id', made.id));
    }
    setF({ name: '', starts_on: '', ends_on: '' }); setPage(emptyDraft()); reload();
  }, 'Cohort created.'); };

  const startEdit = (c: CohortRow) => { act.setError(null); act.setOk(null); setEdit(draftFrom(c)); setEditing(c.id); };
  const saveEdit = (c: CohortRow) => act.run(async () => {
    let cover = edit.cover_path;
    if (edit.coverFile) cover = await uploadCover(c.id, edit.coverFile);
    await write(supabase.from('cohorts').update({ ...draftToPatch(edit), cover_path: cover }).eq('id', c.id));
    // tidy up the replaced photo; failing to delete it is harmless
    if (c.cover_path && c.cover_path !== cover) await supabase.storage.from('course-covers').remove([c.cover_path]).catch(() => undefined);
    setEditing(null); reload();
  }, 'Course page saved.');

  const toggle = (c: string, fac: string, on: boolean) => act.run(async () => {
    await write(on ? supabase.from('cohort_facilitators').delete().eq('cohort_id', c).eq('facilitator_id', fac) : supabase.from('cohort_facilitators').insert({ cohort_id: c, facilitator_id: fac })); reload();
  });
  if (loading && !data) return <Loading />;
  return (
    <Page title="Cohorts" sub="Group learners, write the course page they see, and decide which facilitators run each cohort. Assign learners on the Users page." actions={<ScheduleImport />}>
      <ErrorBanner msg={error ?? act.error} /><OkBanner msg={act.ok} />
      <form onSubmit={create} className="card stack"><h3>New cohort</h3>
        <div className="grid3">
          <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="FMID Cyber Security 2026" /></Field>
          <Field label="Starts"><input type="date" value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} /></Field>
          <Field label="Ends"><input type="date" min={f.starts_on} value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
        </div>
        <h3 style={{ marginTop: 8 }}>Course page</h3>
        <p className="muted" style={{ margin: 0 }}>This is the banner learners see at the top of Today. You can leave it blank now and write it later.</p>
        <CoursePageEditor name={f.name} draft={page} onChange={setPage} />
        <div><button className="btn primary" disabled={act.busy} aria-busy={act.busy}>Create</button></div></form>
      {!data?.cohorts.length ? <Empty>No cohorts yet.</Empty> : data.cohorts.map((c) => (
        <div key={c.id} className="card"><div className="row between"><h3>{c.name}</h3><span className="muted">{data.learners.filter((l) => l.cohort_id === c.id).length} active learner(s) · {c.starts_on ?? '?'} → {c.ends_on ?? '?'}</span></div>
          <div className="muted">Facilitators:</div>
          <div className="row">{data.facs.length === 0 ? <span className="muted">No facilitator accounts yet.</span> : data.facs.map((fac) => { const on = data.links.some((l) => l.cohort_id === c.id && l.facilitator_id === fac.id);
            return <label key={fac.id} className="row"><input type="checkbox" checked={on} onChange={() => toggle(c.id, fac.id, on)} /> {fac.full_name}</label>; })}</div>
          <div style={{ borderTop: '1px solid var(--line)', marginTop: 14, paddingTop: 14 }}>
            {editing === c.id ? (
              <div className="stack">
                <h3>Course page</h3>
                <CoursePageEditor name={c.name} draft={edit} onChange={setEdit} />
                <div className="row">
                  <button className="btn primary" disabled={act.busy} aria-busy={act.busy} onClick={() => saveEdit(c)}>Save course page</button>
                  <button className="btn" disabled={act.busy} onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="row between">
                <span className="muted">{c.description || c.welcome_text || c.course_title ? `Course page: “${c.course_title || c.name}”` : 'No course page written yet. Learners see just the cohort name.'}</span>
                <button className="btn" onClick={() => startEdit(c)}>Edit course page</button>
              </div>
            )}
          </div></div>))}
    </Page>
  );
}
