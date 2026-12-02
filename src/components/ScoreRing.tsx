import { useEffect, useState } from 'react';

/** Safe → green, Caution → amber, everything else → red. */
export function verdictColor(verdict: string): string {
  if (verdict === 'Safe') return '#22c55e';
  if (verdict === 'Caution') return '#f59e0b';
  return '#ef4444';
}

/** The score dial used by both check tabs: the arc sweeps into place on
 *  mount, and the track stays visible at 0 so a zero score never looks
 *  like an empty box. */
export default function ScoreRing({
  score,
  verdict,
  ariaLabel,
  size = 132,
}: {
  score: number;
  verdict: string;
  ariaLabel: string;
  /** Rendered size in px; the drawing scales, so a comparison can show two
   *  smaller dials side by side on a phone. */
  size?: number;
}) {
  const r = 52;
  const circumference = 2 * Math.PI * r;
  const target = circumference - (score / 100) * circumference;
  const [offset, setOffset] = useState(circumference);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOffset(target));
    return () => cancelAnimationFrame(id);
  }, [target]);

  const color = verdictColor(verdict);
  return (
    <svg
      className="score-ring"
      width={size}
      height={size}
      viewBox="0 0 132 132"
      role="img"
      aria-label={ariaLabel}
    >
      <circle cx="66" cy="66" r={r} fill="none" stroke="#2b3750" strokeWidth="11" />
      <circle
        className="arc"
        cx="66"
        cy="66"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 66 66)"
        style={{ filter: `drop-shadow(0 0 9px ${color}55)` }}
      />
      <text x="66" y="65" textAnchor="middle" fill="#e9eef7" fontSize="32" fontWeight="800">
        {score}
      </text>
      <text x="66" y="84" textAnchor="middle" fill="#7d8ba1" fontSize="11">
        / 100
      </text>
    </svg>
  );
}
