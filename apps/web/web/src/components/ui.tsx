import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ACTIVITY, type ActivityType } from '../lib/models';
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
export const Empty = ({ children, icon = 'folder' }: { children: ReactNode; icon?: IconName }) => <div className="empty"><Icon name={icon} size={28} />{children}</div>;

export function Field({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) {
  return <label className="f" style={style}>{label}{children}</label>;
}
export function ActivityBadge({ type }: { type: ActivityType }) {
  const a = ACTIVITY[type] ?? ACTIVITY.other;
  // category = solid Vision / primary fill with white text (statuses use the softer tones below, so the two never look alike)
  return <span className="badge solid" style={{ background: a.bg, color: a.color }}>{a.label}</span>;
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

/**
 * Pop-up built on the native <dialog>: focus trapping, the Esc key and screen readers work without a library.
 * Children are only mounted while it is open, so a form inside always starts fresh.
 */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal${wide ? ' wide' : ''}`} onClose={onClose} aria-label={title}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="row between"><h3 style={{ margin: 0 }}>{title}</h3>
        <button type="button" className="btn quiet" onClick={onClose} aria-label="Close">Close</button></div>
      {open && children}
    </dialog>
  );
}

/** Accessible tab strip (role="tablist", arrow keys, Home / End). The caller decides what each tab shows. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; badge?: number }[]; value: T; onChange: (id: T) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    const next = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next < 0) return;
    e.preventDefault(); onChange(tabs[next].id); refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button key={t.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${t.id}`} aria-selected={value === t.id}
          aria-controls={`panel-${t.id}`} tabIndex={value === t.id ? 0 : -1} className={`tab${value === t.id ? ' on' : ''}`}
          onClick={() => onChange(t.id)} onKeyDown={(e) => onKey(e, i)}>
          {t.label}{!!t.badge && <span className="tabbadge">{t.badge}</span>}
        </button>))}
    </div>
  );
}
export const TabPanel = ({ id, children }: { id: string; children: ReactNode }) => <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>{children}</div>;

/** A number with a label. With `to` the whole tile is a link (dashboard tiles deep-link to a filtered page). */
export function Stat({ n, label, to, tone }: { n: ReactNode; label: string; to?: string; tone?: 'warn' | 'ok' | 'bad' }) {
  const body = <div className={`card stat${tone ? ` stat-${tone}` : ''}`}><div className="statn">{n}</div><div className="statl">{label}</div></div>;
  return to ? <Link to={to} className="statlink">{body}</Link> : body;
}

/** Horizontal bar used by the insight panels: plain HTML/CSS, so no chart library is shipped. */
export function Bar({ label, value, max, text, color }: { label: string; value: number; max: number; text?: string; color?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="barrow"><span className="barlabel">{label}</span>
      <span className="bartrack" aria-hidden="true"><span className="barfill" style={{ width: `${pct}%`, background: color }} /></span>
      <span className="barval">{text ?? value}</span></div>
  );
}

export const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
