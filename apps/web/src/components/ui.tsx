import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'; import { ACTIVITY, type ActivityType } from '../lib/models';
import { Icon, type IconName } from './Icon';

export function Page({ title, sub, actions, children, headingLevel = 1 }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode; headingLevel?: 1 | 2 }) {
  const H = headingLevel === 1 ? 'h1' : 'h2';   // a page that already has an h1 (e.g. the course banner) passes 2
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><H className="pagetitle">{title}</H>{sub && <p className="sub" style={{ margin: 0 }}>{sub}</p>}</div>
        {actions && <div className="row noprint">{actions}</div>}
      </div>
      {children}
    </>
  );
}

export const ErrorBanner = ({ msg }: { msg?: string | null }) => (msg ? <div className="banner err" role="alert"><Icon name="alert" size={18} /><span>{msg}</span></div> : null);
/** Success message. By default a toast that confirms the action and leaves by itself; `persist` keeps it inline (e.g. on the sign-in form). */
export function OkBanner({ msg, persist }: { msg?: string | null; persist?: boolean }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setShown(msg ?? null);
    if (!msg || persist) return;
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [msg, persist]);
  if (!shown) return null;
  if (persist) return <div className="banner ok" role="status"><Icon name="checkCircle" size={18} /><span>{shown}</span></div>;
  return (
    <div className="toast" role="status">
      <Icon name="checkCircle" size={20} /><span>{shown}</span>
      <button type="button" className="toast-x" aria-label="Dismiss message" onClick={() => setShown(null)}><Icon name="close" size={16} /></button>
    </div>
  );
}
/** Placeholder shapes that hold the layout while data loads. The text is for screen readers. */
export const Loading = ({ what = 'Loading…' }: { what?: string }) => (
  <div className="skel-wrap" role="status" aria-live="polite">
    <span className="sr-only">{what}</span>
    <div className="skel skel-title" /><div className="skel skel-line" />
    <div className="skel skel-card" /><div className="skel skel-card short" />
  </div>
);
export const Empty = ({ children, icon }: { children: ReactNode; icon?: IconName }) => (
  <div className={icon ? 'empty' : 'empty empty-text'}>
    {icon && <Icon name={icon} size={28} />}
    {children}
  </div>
);

export function Field({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) {
  return <label className="f" style={style}>{label}{children}</label>;
}
export function ActivityBadge({ type }: { type: ActivityType }) {
  const a = ACTIVITY[type] ?? ACTIVITY.other;
  return <span className="badge">{a.label}</span>;
}
/** Soft status colours, all from the brand palette. `warn` = needs attention, `locked` = signed off. */
export type Tone = 'neutral' | 'ok' | 'info' | 'warn' | 'leave' | 'bad' | 'live' | 'locked';
export function Pill({ children, tone = 'neutral', icon, pulse, className }: { children: ReactNode; tone?: Tone; icon?: IconName; pulse?: boolean; className?: string }) {
  return <span className={`badge tone-${tone}${className ? ` ${className}` : ''}`}>{pulse && <span className="pulse" aria-hidden="true" />}{icon && <Icon name={icon} size={13} />}{children}</span>;
}
export const STATUS_TONE: Record<string, Tone> = {
  present: 'ok', late: 'info', absent: 'bad', on_leave: 'leave',
  pending: 'info', approved: 'ok', rejected: 'bad', cancelled: 'neutral',
  open: 'bad', in_progress: 'info', resolved: 'ok',
};
const STATUS_ICON: Record<string, IconName | undefined> = { present: 'check', approved: 'check', resolved: 'check', absent: 'alert', rejected: 'alert', open: 'alert' };
export function StatusPill({ status, label, fresh }: { status: string; label?: string; fresh?: boolean }) {
  return <Pill tone={STATUS_TONE[status] ?? 'neutral'} icon={STATUS_ICON[status]} className={fresh ? 'pop' : undefined}>{label ?? status.replace('_', ' ')}</Pill>;
}
export function CohortSelect({ cohorts, value, onChange, required }: { cohorts: { id: string; name: string }[]; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} required={required}>
      <option value="">Select cohort…</option>
      {cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

export function Modal({ open, onClose, title, children }:
  { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="modal" aria-labelledby={heading} onClose={onClose}
            onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="row between"><h3 id={heading} style={{ margin: 0 }}>{title}</h3>
        <button type="button" className="btn quiet" onClick={onClose} aria-label="Close">Close</button></div>
      {open && children}
    </dialog>
  );
}
