import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';

const H = 180;
const PAD = { left: 46, right: 14, top: 12, bottom: 26 };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const el = ref.current!;
    const watch = new ResizeObserver(() => setWidth(Math.max(240, el.clientWidth)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface Datum {
  value: number;
  /** Short text for the axis. */
  tick: string;
  /** Full text for the tooltip and the table. */
  label: string;
}

function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * mag).find((s) => s >= raw)!);
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; t < hi + step; t += step) out.push(t);
  return out;
}

interface Props {
  title: string;
  caption: string;
  data: Datum[];
  kind: 'line' | 'bar';
  unit?: string;
  /** Fixes the scale, such as 0 to 100 for percentages. */
  range?: [number, number];
  column: string;
}

export function Chart({ title, caption, data, kind, unit = '', range, column }: Props) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const values = data.map((d) => d.value);
  const ticks = range
    ? [range[0], (range[0] + range[1]) / 2, range[1]]
    : niceTicks(kind === 'bar' ? 0 : Math.min(...values), Math.max(...values, 1));
  const lo = ticks[0];
  const hi = ticks.at(-1)!;
  const plot = width - PAD.left - PAD.right;
  const slot = plot / data.length;
  const x = (i: number) =>
    kind === 'bar' ? PAD.left + slot * (i + 0.5)
      : data.length === 1 ? PAD.left + plot / 2 : PAD.left + (plot * i) / (data.length - 1);
  const y = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - (v - lo) / (hi - lo));
  const barWidth = Math.max(1, Math.min(28, slot - 2));
  const format = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${unit}`;

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
    const i = kind === 'bar' ? Math.floor(px / slot) : Math.round((px / plot) * (data.length - 1));
    setActive(Math.max(0, Math.min(data.length - 1, i)));
  };
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setActive((a) => Math.max(0, Math.min(data.length - 1, (a ?? data.length - 1 - step) + step)));
  };
  const last = data.length - 1;
  const point = active !== null ? data[active] : undefined;

  return (
    <figure className="chart">
      <figcaption>
        <h3>{title}</h3>
        <p className="muted">{caption}</p>
      </figcaption>
      <div className="plot" ref={ref}>
        <svg
          width={width} height={H} role="img" tabIndex={0}
          aria-label={`${title}. ${caption} Latest value: ${format(data[last].value)}. Use the left and right arrow keys to read each value.`}
          onPointerMove={move} onPointerDown={move} onPointerLeave={() => setActive(null)} onKeyDown={key} onBlur={() => setActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">{format(t)}</text>
            </g>
          ))}
          {point && kind === 'line' && <line x1={x(active!)} x2={x(active!)} y1={PAD.top} y2={H - PAD.bottom} className="cursor" />}
          {kind === 'line' ? (
            <>
              <polyline points={data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ')} className="series" />
              <circle cx={x(active ?? last)} cy={y(data[active ?? last].value)} r={4.5} className="dot" />
            </>
          ) : (
            data.map((d, i) => {
              const h = y(lo) - y(d.value);
              const r = Math.min(4, h, barWidth / 2);
              const left = x(i) - barWidth / 2;
              return h > 0 ? (
                <path
                  key={i} className={`bar${active === i ? ' active' : ''}`}
                  d={`M${left},${y(lo)}v${-(h - r)}q0,${-r} ${r},${-r}h${barWidth - 2 * r}q${r},0 ${r},${r}v${h - r}z`}
                />
              ) : null;
            })
          )}
          <text x={data.length > 1 ? PAD.left : x(0)} y={H - 6} textAnchor={data.length > 1 ? 'start' : 'middle'}>{data[0].tick}</text>
          {data.length > 1 && <text x={width - PAD.right} y={H - 6} textAnchor="end">{data[last].tick}</text>}
        </svg>
        {point && (
          <div className="tooltip" role="status" style={{ left: Math.max(70, Math.min(width - 70, x(active!))) }}>
            <b>{format(point.value)}</b> {point.label}
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <thead><tr><th scope="col">{column}</th><th scope="col">Value</th></tr></thead>
            <tbody>{data.map((d, i) => <tr key={i}><td>{d.label}</td><td>{format(d.value)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function Counts({ title, caption, rows }: {
  title: string;
  caption: string;
  /** `text` replaces the plain count next to the bar. */
  rows: { label: string; count: number; text?: string }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <figure className="chart">
      <figcaption><h3>{title}</h3><p className="muted">{caption}</p></figcaption>
      <table className="counts">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td className="track"><span style={{ width: `${(r.count / max) * 100}%` }} /></td>
              <td>{r.text ?? r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** The player's winning chance through a game. Selecting a point opens that position. */
export function GameGraph({ chances, ply, marks, onSelect }: {
  chances: number[];
  ply: number;
  marks: number[];
  onSelect: (ply: number) => void;
}) {
  const n = Math.max(1, chances.length - 1);
  const x = (i: number) => (i / n) * 100;
  const area = `0,100 ${chances.map((c, i) => `${x(i)},${100 - c}`).join(' ')} 100,100`;
  return (
    <div className="game-graph">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={area} />
        <line x1="0" x2="100" y1="50" y2="50" className="half" />
        <line x1={x(ply)} x2={x(ply)} y1="0" y2="100" className="now" />
      </svg>
      {marks.map((m) => <span key={m} className="flag" style={{ left: `${x(m)}%`, top: `${100 - chances[m]}%` }} />)}
      <input
        type="range" min={0} max={n} value={ply} aria-label="Position in the game"
        aria-valuetext={`Position ${ply} of ${n}. Your winning chance is ${Math.round(chances[ply])}%.`}
        onChange={(e) => onSelect(Number(e.target.value))}
      />
    </div>
  );
}
