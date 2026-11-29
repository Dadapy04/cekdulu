// Small formatting helpers (original code for CekDulu).

export function fmtUsd(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)} jt`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)} rb`;
  if (n > 0 && n < 0.01) return `$${n.toFixed(10).replace(/0+$/, '').replace(/\.$/, '')}`;
  return `$${n.toFixed(2)}`;
}

export function fmtPct(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return `${n.toFixed(1)}%`;
}

export function fmtNum(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toLocaleString('id-ID');
}

/** Count words the way a Shorts script is counted: whitespace-separated tokens. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => w.length > 0).length;
}
