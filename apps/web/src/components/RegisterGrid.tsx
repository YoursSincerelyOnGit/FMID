import { Link } from 'react-router-dom';
import type { Register } from '../lib/register';
import { ACTIVITY, type ActivityType } from '../lib/models';

const ACT_BY_SHORT = Object.fromEntries(Object.entries(ACTIVITY).map(([k, v]) => [v.short, k])) as Record<string, ActivityType>;

export function RegisterGrid({ reg, linkLearners }: { reg: Register; linkLearners?: boolean }) {
  return (
    <>
      <div className="tablewrap"><table className="reg">
        <thead><tr><th>Learner</th>{reg.dates.map((d) => { const a = ACTIVITY[ACT_BY_SHORT[reg.dateActivity[d]] ?? 'other'];
          return <th key={d} style={{ background: a.bg, color: a.color }}>{d.slice(5)}<br />{a.short}</th>; })}<th>P</th><th>A</th><th>L</th></tr></thead>
        <tbody>{reg.learners.map((l) => (
          <tr key={l.id}>
            <td>{linkLearners ? <Link to={`/register/learners/${l.id}`}>{l.name}</Link> : l.name}</td>
            {reg.dates.map((d) => <td key={d}>{(l.cells[d] ?? []).map((c, i) => (
              <span key={i} className={`code ${c.code}`} title={`${c.title}${c.verified ? ' (verified)' : ' (not verified)'}${c.flagged ? ' — evidence/manual' : ''}`}>
                {c.code}{c.flagged ? '*' : ''}{!c.verified && c.code !== '·' ? '○' : ''} </span>))}</td>)}
            <td><b>{l.present}</b></td><td><b>{l.absent}</b></td><td><b>{l.leave}</b></td>
          </tr>))}
          {reg.learners.length === 0 && <tr><td colSpan={reg.dates.length + 4} className="muted">No sessions in this period.</td></tr>}</tbody>
      </table></div>
      <p className="muted">P present · LT late · A absent · L leave (ML maternity/extended) · · not yet recorded · * verified by evidence/manual, not GPS · ○ not yet verified by facilitator</p>
    </>
  );
}
