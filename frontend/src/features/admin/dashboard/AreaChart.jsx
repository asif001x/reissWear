import { useEffect, useId, useRef, useState } from 'react';
import { bucketLabel, bucketTitle, labelledIndexes, niceMax, smoothPath } from './chartScale.js';

const HEIGHT = 260;
const PAD = { top: 16, right: 12, bottom: 28, left: 60 };
const GRID_STEPS = [0, 0.25, 0.5, 0.75, 1];

/** Width of the element (ResizeObserver; a fixed fallback where it does not exist). */
function useWidth(fallback = 640) {
  const ref = useRef(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * Single-series area chart in SVG (no chart library): a smooth line over a soft gradient, a
 * crosshair and tooltip on hover or tap. Decorative for screen readers: the parent renders the
 * same figures as a table.
 * @param {{ period: string, buckets: { start: string, value: number, detail?: string }[],
 *   format: (n: number) => string, axisFormat: (n: number) => string, label: string }} props
 */
export default function AreaChart({ period, buckets, format, axisFormat, label }) {
  const gradientId = useId();
  const shadowId = useId();
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);

  const max = niceMax(Math.max(0, ...buckets.map((b) => b.value)));
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i) =>
    PAD.left + (buckets.length === 1 ? plotW / 2 : (i / (buckets.length - 1)) * plotW);
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const points = buckets.map((b, i) => [x(i), y(b.value)]);
  const line = smoothPath(points);
  const baseline = PAD.top + plotH;
  const area = points.length
    ? `${line}L${points.at(-1)[0]},${baseline}L${points[0][0]},${baseline}Z`
    : '';
  const labelled = labelledIndexes(buckets.length);

  const pick = (clientX) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !buckets.length) return;
    const relative = (clientX - box.left - PAD.left) / plotW;
    setActive(
      Math.min(buckets.length - 1, Math.max(0, Math.round(relative * (buckets.length - 1)))),
    );
  };

  const current = active === null ? null : buckets[active];
  const left = active === null ? 0 : x(active);
  const shift = left < width * 0.2 ? '0%' : left > width * 0.8 ? '-100%' : '-50%';

  return (
    <div ref={ref} className="relative w-full select-none">
      <svg
        width={width}
        height={HEIGHT}
        aria-hidden="true"
        data-testid="area-chart"
        className="block overflow-visible"
        onMouseMove={(event) => pick(event.clientX)}
        onMouseLeave={() => setActive(null)}
        onClick={(event) => pick(event.clientX)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c6cf2" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#7c6cf2" stopOpacity="0.02" />
          </linearGradient>
          <filter id={shadowId} x="-5%" y="-20%" width="110%" height="160%">
            <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#6d5dfc" floodOpacity="0.28" />
          </filter>
        </defs>

        {GRID_STEPS.map((step) => (
          <g key={step}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(max * step)}
              y2={y(max * step)}
              stroke={step === 0 ? '#cbd5e1' : '#e2e8f0'}
              strokeDasharray={step === 0 ? undefined : '4 4'}
            />
            <text
              x={PAD.left - 10}
              y={y(max * step)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-slate-500 text-[11px] tabular-nums"
            >
              {axisFormat(max * step)}
            </text>
          </g>
        ))}

        {buckets.map((b, i) =>
          labelled.has(i) ? (
            <text
              key={b.start}
              x={x(i)}
              y={HEIGHT - 6}
              textAnchor={i === buckets.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}
              className="fill-slate-500 text-[11px]"
            >
              {bucketLabel(period, b.start)}
            </text>
          ) : null,
        )}

        <path d={area} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke="#6d5dfc"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${shadowId})`}
        />

        {current && (
          <g>
            <line
              x1={left}
              x2={left}
              y1={PAD.top}
              y2={baseline}
              stroke="#94a3b8"
              strokeDasharray="3 3"
            />
            <circle cx={left} cy={y(current.value)} r="7" fill="#6d5dfc" fillOpacity="0.18" />
            <circle
              cx={left}
              cy={y(current.value)}
              r="4.5"
              fill="#6d5dfc"
              stroke="#fff"
              strokeWidth="2"
            />
          </g>
        )}
      </svg>

      {current && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 z-10 rounded-xl bg-slate-900/95 px-3 py-2 text-xs whitespace-nowrap text-white shadow-xl ring-1 ring-white/10"
          style={{ left, transform: `translateX(${shift})` }}
        >
          <p className="text-slate-300">{bucketTitle(period, current.start)}</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums">
            {label}: {format(current.value)}
          </p>
          {current.detail && <p className="text-slate-300">{current.detail}</p>}
        </div>
      )}
    </div>
  );
}
