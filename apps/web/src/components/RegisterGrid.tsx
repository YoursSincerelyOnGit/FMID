import { Link } from 'react-router-dom';
import { attendanceCode, registerLegend, type Register } from '../lib/register';
import { ACTIVITY, type ActivityType } from '../lib/models';

const ACT_BY_SHORT = Object.fromEntries(Object.entries(ACTIVITY).map(([k, v]) => [v.short, k])) as Record<string, ActivityType>;

export function RegisterGrid({ reg, dates = reg.dates, linkLearners }: { reg: Register; dates?: string[]; linkLearners?: boolean }) {
  return (
    <>
      <div className="tablewrap"><table className="reg">
        <thead><tr><th>Learner</th>{dates.map((d) => {
          const activity = reg.dateActivity[d];
          const a = ACTIVITY[ACT_BY_SHORT[activity] ?? 'other'];
          return <th scope="col" key={d} style={{ background: a.bg, color: a.color }}>{d.slice(5)}<br />{activity}</th>;
        })}<th title="Present or late">P</th><th title="Absent">A</th><th title="Leave">L</th></tr></thead>
        <tbody>{reg.learners.map((l) => (
          <tr key={l.id}>
            <td>{linkLearners ? <Link to={`/register/learners/${l.id}`}>{l.name}</Link> : l.name}</td>
            {dates.map((d) => <td key={d}>{(l.cells[d] ?? []).map((c, i) => (
              <span key={i} className={`code ${c.code}`} title={`${c.title}${c.verified ? ' (verified)' : ' (not verified)'}${c.flagged ? ' — remote, evidence or manual entry' : ''}`}>
                {attendanceCode(c)} </span>))}</td>)}
            <td><b>{l.present}</b></td><td><b>{l.absent}</b></td><td><b>{l.leave}</b></td>
          </tr>))}
          {reg.learners.length === 0 && <tr><td colSpan={dates.length + 4} className="muted">No learners on the register for this period.</td></tr>}</tbody>
      </table></div>
      <p className="muted">{registerLegend}. Totals count sessions in the full period. Multiple sessions on a day appear in start-time order.</p>
    </>
  );
}
