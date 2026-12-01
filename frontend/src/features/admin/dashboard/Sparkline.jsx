import { useId } from 'react';
import { smoothPath } from './chartScale.js';

const W = 112;
const H = 44;

/** Tiny decorative trend line (the card's number and caption carry the meaning). */
export default function Sparkline({ values, color }) {
  const id = useId();
  if (!values || values.length < 2) return null;
  const max = Math.max(...values, 1);
  const points = values.map((v, i) => [
    2 + (i / (values.length - 1)) * (W - 4),
    H - 4 - (v / max) * (H - 10),
  ]);
  const line = smoothPath(points);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${points.at(-1)[0]},${H}L${points[0][0]},${H}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  );
}
