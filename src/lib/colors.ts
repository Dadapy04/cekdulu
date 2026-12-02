// The one place a verdict becomes a colour.
//
// Kept out of the components so the pure card model can use it without
// pulling React (or a canvas) into the offline self-test.

export function verdictColor(verdict: string): string {
  if (verdict === 'Safe') return '#22c55e';
  if (verdict === 'Caution') return '#f59e0b';
  return '#ef4444';
}
