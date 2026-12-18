import { ArrowUpRight, ChevronDown, CircleAlert, Table2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { MetricUnit } from "../shared/assistant";
import { axisLabel, valueLabel } from "./finance";

export function Panel({ title, description, action, children }: {
  title: string; description?: ReactNode; action?: ReactNode; children: ReactNode;
}) {
  return <section className="panel">
    <header className="panel-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header>
    {children}
  </section>;
}

export function AskLink({ href, children = "Ask FinSight" }: { href: string; children?: ReactNode }) {
  return <a className="ask-link" href={href}>{children}<ArrowUpRight size={14} aria-hidden /></a>;
}

export function Notice({ children, title, action }: { children?: ReactNode; title: string; action?: ReactNode }) {
  return <div className="notice" role="status"><CircleAlert size={18} aria-hidden /><div><strong>{title}</strong>{children && <p>{children}</p>}</div>{action}</div>;
}

export type Column = { label: string; numeric?: boolean; period?: boolean };
export function ValueTable({ label, columns, rows }: { label: string; columns: Column[]; rows: ReactNode[][] }) {
  if (!rows.length) return <p className="empty-data">No rows for this scope.</p>;
  const classes = columns.map(({ numeric, period }) => numeric ? "numeric" : period ? "period-column" : undefined);
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
    <table>
      <caption className="sr-only">{label}</caption>
      <thead><tr>{columns.map((column, index) => <th key={index} scope="col" className={classes[index]}>{column.label}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => j === 0
        ? <th key={j} scope="row" className={classes[j]}>{cell}</th>
        : <td key={j} className={classes[j]}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export function Disclosure({ label, children, icon = false }: { label: string; children: ReactNode; icon?: boolean }) {
  return <details className="disclosure">
    <summary>{icon && <Table2 size={15} aria-hidden />}<span>{label}</span><ChevronDown size={15} aria-hidden /></summary>
    <div className="disclosure-content">{children}</div>
  </details>;
}

export const palette = ["#526D50", "#596788", "#78571D", "#943D35"];
export type Series = { label: string; values: Array<number | null>; kind?: "line" | "bar" };

export function chartBucket(x: number, left: number, right: number, count: number) {
  return x >= left && x < right && right > left && count > 0 ? Math.floor((x - left) / (right - left) * count) : null;
}

function scaleTicks(values: number[]) {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (lo === hi) return [0, 1, 2, 3, 4];
  const nominal = (hi - lo) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(nominal));
  const step = magnitude * ([1, 2, 2.5, 5, 10].find((factor) => factor >= nominal / magnitude) ?? 10);
  const first = Math.floor(lo / step);
  return Array.from({ length: Math.ceil(hi / step) - first + 1 }, (_, i) => (first + i) * step);
}

export function FinancialChart({ title, labels, tickLabels = labels, unit, series, height = 238 }: {
  title: string; labels: string[]; tickLabels?: string[]; unit: MetricUnit; series: Series[]; height?: number;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const dismissed = useRef<number | null>(null);
  useEffect(() => {
    const element = plot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(220, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (hover === null) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") {
        dismissed.current = hover;
        setHover(null);
      }
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [hover]);
  const values = series.flatMap((line) => line.values.filter((value): value is number => value !== null));
  if (!values.length || !labels.length) return <p className="empty-data">Chart values are unavailable for this scope.</p>;
  const ticks = scaleTicks(values);
  const min = ticks[0];
  const max = ticks.at(-1)!;
  const left = unit === "pence" ? 64 : 52;
  const right = width - 12;
  const bottom = height - 33;
  const top = 15;
  const step = (right - left) / labels.length;
  const x = (index: number) => left + step * (index + 0.5);
  const y = (value: number) => top + (max - value) / (max - min) * (bottom - top);
  const barCount = series.filter(({ kind }) => kind === "bar").length;
  const barWidth = Math.min(22, step * 0.70 / Math.max(1, barCount));
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor((right - left) / 49))));
  return <figure className="chart" aria-label={title}>
    <ul className="chart-legend" aria-label="Chart series">
      {series.map(({ label, kind }, index) => <li key={label}>
        <span className={kind === "bar" ? "series-bar" : "series-line"} style={{ backgroundColor: palette[index % palette.length] }} />
        {label}
      </li>)}
    </ul>
    <div className="chart-plot" ref={plot} onPointerLeave={() => { dismissed.current = null; setHover(null); }}>
      <svg role="img" aria-label={title + ". Exact values are listed below."} viewBox={"0 0 " + width + " " + height}
        onPointerMove={(event) => {
          const svg = event.currentTarget;
          const matrix = svg.getScreenCTM();
          if (!matrix) return;
          const point = svg.createSVGPoint();
          point.x = event.clientX;
          point.y = event.clientY;
          const i = chartBucket(point.matrixTransform(matrix.inverse()).x, left, right, labels.length);
          if (i !== dismissed.current) dismissed.current = null;
          setHover(i === dismissed.current ? null : i);
        }}>
        {ticks.map((tick) => <g key={tick}>
          <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "chart-zero" : "chart-grid"} />
          <text x={left - 9} y={y(tick) + 4} textAnchor="end">{axisLabel(tick, unit)}</text>
        </g>)}
        {hover !== null && hover < labels.length && <rect x={x(hover) - step / 2} y={top} width={step} height={bottom - top} fill="#e8eddd" opacity=".5" />}
        {series.map((line, seriesIndex) => {
          const stroke = palette[seriesIndex % palette.length];
          if (line.kind === "bar") {
            const barIndex = series.slice(0, seriesIndex).filter(({ kind }) => kind === "bar").length;
            return <g key={line.label}>{line.values.map((value, i) => value === null ? null :
              <rect key={i} x={x(i) + barWidth * (barIndex - barCount / 2)} y={Math.min(y(value), y(0))}
                height={Math.max(Math.abs(y(0) - y(value)), 1.5)} width={Math.max(2, barWidth - (barCount > 1 ? 2 : 0))}
                fill={stroke} rx={1.5} />)}</g>;
          }
          const path = line.values.map((value, i) => value === null ? "" :
            (i === 0 || line.values[i - 1] === null ? "M " : "L ") + x(i) + " " + y(value)).join(" ");
          return <g key={line.label}>
            <path d={path} fill="none" stroke={stroke} strokeWidth="2.5"
              strokeDasharray={seriesIndex === 1 ? "6 4" : undefined} strokeLinejoin="round" />
            {line.values.map((value, i) => value === null ? null :
              <circle key={i} cx={x(i)} cy={y(value)} r={i === hover ? 4.5 : 2.35} fill={stroke} stroke="white" strokeWidth="0.8" />)}
          </g>;
        })}
        {tickLabels.map((label, index) => index % every === 0 &&
          <text key={index} x={x(index)} y={bottom + 22} textAnchor="middle">{label.length > 12 ? label.slice(0, 11) + "…" : label}</text>)}
      </svg>
      {hover !== null && hover < labels.length && <div className="chart-tooltip" aria-hidden="true"
        style={{ left: Math.max(8, Math.min(width - 236, x(hover) - 114)) }}>
        <strong>{labels[hover]}</strong>
        {series.map((line) => <span key={line.label}>{line.label}<b>{valueLabel(line.values[hover] ?? null, unit)}</b></span>)}
      </div>}
    </div>
  </figure>;
}
