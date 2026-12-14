import { addDays, monthRange, saToday } from '../../lib/time';

/** This month / Last month / Custom, plus the two date inputs. The caller owns from/to (state or URL). */
export function PeriodFilter({ from, to, onChange, maxTo }: { from: string; to: string; onChange: (from: string, to: string) => void; maxTo?: string }) {
  const today = saToday();
  const thisM = monthRange(today);
  const lastM = monthRange(addDays(thisM.first, -1));
  const preset = from === thisM.first && to === thisM.last ? 'this' : from === lastM.first && to === lastM.last ? 'last' : 'custom';
  return (
    <div className="card row" style={{ alignItems: 'end' }}>
      <div className="chipbar" style={{ margin: 0 }} role="group" aria-label="Period">
        <button type="button" className={`chip${preset === 'this' ? ' on' : ''}`} onClick={() => onChange(thisM.first, thisM.last)}>This month</button>
        <button type="button" className={`chip${preset === 'last' ? ' on' : ''}`} onClick={() => onChange(lastM.first, lastM.last)}>Last month</button>
        <button type="button" className={`chip${preset === 'custom' ? ' on' : ''}`} onClick={() => onChange(from, to)}>Custom</button>
      </div>
      <label className="f">From<input type="date" value={from} max={maxTo} onChange={(e) => onChange(e.target.value, to < e.target.value ? e.target.value : to)} /></label>
      <label className="f">To<input type="date" value={to} min={from} max={maxTo} onChange={(e) => onChange(from, e.target.value)} /></label>
    </div>
  );
}
