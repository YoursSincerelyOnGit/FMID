import type { CSSProperties, ReactNode } from 'react';
import { ACTIVITY, type ActivityType } from '../lib/models';

export function Page({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><h1>{title}</h1>{sub && <p className="sub" style={{ margin: 0 }}>{sub}</p>}</div>
        {actions && <div className="row noprint">{actions}</div>}
      </div>
      {children}
    </>
  );
}
export const ErrorBanner = ({ msg }: { msg?: string | null }) => (msg ? <div className="banner err" role="alert">{msg}</div> : null);
export const OkBanner = ({ msg }: { msg?: string | null }) => (msg ? <div className="banner ok" role="status">{msg}</div> : null);
export const Loading = ({ what = 'Loading…' }: { what?: string }) => <p className="muted" style={{ padding: 12 }}>{what}</p>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export function Field({ label, children, style }: { label: string; children: ReactNode; style?: CSSProperties }) {
  return <label className="f" style={style}>{label}{children}</label>;
}
export function ActivityBadge({ type }: { type: ActivityType }) {
  const a = ACTIVITY[type] ?? ACTIVITY.other;
  return <span className="badge" style={{ background: a.bg, color: a.color }}>{a.label}</span>;
}
export function Pill({ children, bg = '#f3f4f6', color = '#374151' }: { children: ReactNode; bg?: string; color?: string }) {
  return <span className="badge" style={{ background: bg, color }}>{children}</span>;
}
export const STATUS_COLORS: Record<string, [string, string]> = {
  present: ['#dcfce7', '#166534'], late: ['#fef3c7', '#92400e'], absent: ['#fee2e2', '#991b1b'], on_leave: ['#dbeafe', '#1e40af'],
  pending: ['#fef3c7', '#92400e'], approved: ['#dcfce7', '#166534'], rejected: ['#fee2e2', '#991b1b'], cancelled: ['#f3f4f6', '#4b5563'],
  open: ['#fee2e2', '#991b1b'], in_progress: ['#fef3c7', '#92400e'], resolved: ['#dcfce7', '#166534'],
};
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const [bg, color] = STATUS_COLORS[status] ?? ['#f3f4f6', '#374151'];
  return <Pill bg={bg} color={color}>{label ?? status.replace('_', ' ')}</Pill>;
}
export function CohortSelect({ cohorts, value, onChange, required }: { cohorts: { id: string; name: string }[]; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} required={required}>
      <option value="">Select cohort…</option>
      {cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}
