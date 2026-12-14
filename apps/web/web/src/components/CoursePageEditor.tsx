import { useEffect, useMemo, useRef } from 'react';
import type { CoursePage } from '../lib/models';
import { Field } from './ui';
import { CourseHero } from './CourseHero';
import { Icon } from './Icon';

export type CourseDraft = {
  course_title: string; welcome_text: string; description: string; objectives: string;   // objectives: one per line
  cover_path: string | null; coverFile: File | null;
};
export const emptyDraft = (): CourseDraft => ({ course_title: '', welcome_text: '', description: '', objectives: '', cover_path: null, coverFile: null });
export const draftFrom = (c: Partial<CoursePage>): CourseDraft => ({
  course_title: c.course_title ?? '', welcome_text: c.welcome_text ?? '', description: c.description ?? '',
  objectives: (c.objectives ?? []).join('\n'), cover_path: c.cover_path ?? null, coverFile: null,
});
const parseObjectives = (t: string) => t.split('\n').map((l) => l.replace(/^[\s\-*•]+/, '').trim()).filter(Boolean).slice(0, 12);
/** The columns this editor owns (cover_path is handled by the caller because it may need an upload first). */
export const draftToPatch = (d: CourseDraft) => ({
  course_title: d.course_title.trim() || null, welcome_text: d.welcome_text.trim() || null,
  description: d.description.trim() || null, objectives: parseObjectives(d.objectives),
});

export function CoursePageEditor({ name, draft, onChange }: { name: string; draft: CourseDraft; onChange: (d: CourseDraft) => void }) {
  const set = (patch: Partial<CourseDraft>) => onChange({ ...draft, ...patch });
  const fileRef = useRef<HTMLInputElement>(null);
  const blob = useMemo(() => (draft.coverFile ? URL.createObjectURL(draft.coverFile) : null), [draft.coverFile]);
  useEffect(() => () => { if (blob) URL.revokeObjectURL(blob); }, [blob]);
  const preview: CoursePage = { name: name.trim() || 'Course name', ...draftToPatch(draft), cover_path: draft.cover_path };
  const hasPhoto = !!(draft.coverFile || draft.cover_path);
  return (
    <div className="stack">
      <div className="grid2">
        <Field label="Course title"><input maxLength={120} value={draft.course_title} onChange={(e) => set({ course_title: e.target.value })} placeholder="AI Software development" /></Field>
        <Field label="Welcome line"><input maxLength={240} value={draft.welcome_text} onChange={(e) => set({ welcome_text: e.target.value })} placeholder="Welcome to this lesson on the evolution of AI." /></Field>
      </div>
      <Field label="Description">
        <textarea rows={5} maxLength={2000} value={draft.description} onChange={(e) => set({ description: e.target.value })}
          placeholder="Tell learners what this course covers and why it matters. Leave a blank line to start a new paragraph." />
        <span className="muted" style={{ fontWeight: 400 }}>{draft.description.length} / 2000</span>
      </Field>
      <Field label="Objectives (one per line, up to 12)">
        <textarea rows={4} value={draft.objectives} onChange={(e) => set({ objectives: e.target.value })} placeholder={'Explain how AI has progressed over time\nDefine AI in computer science terms'} />
      </Field>
      <div className="row">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) set({ coverFile: f }); e.target.value = ''; }} />
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}><Icon name="paperclip" /> {hasPhoto ? 'Change cover photo' : 'Add cover photo'}</button>
        {hasPhoto && <button type="button" className="btn quiet" onClick={() => set({ coverFile: null, cover_path: null })}>Remove photo</button>}
        <span className="muted">Optional. JPG, PNG or WebP, up to 3 MB. Wide photos work best; the text sits on a dark overlay.</span>
      </div>
      <div>
        <div className="muted" style={{ marginBottom: 6 }}>Preview of what learners see</div>
        <CourseHero page={preview} coverSrc={blob} preview />
      </div>
    </div>
  );
}
