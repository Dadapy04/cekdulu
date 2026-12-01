// Small formatting helpers (original code for CheckFirst).

export function fmtUsd(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  if (n > 0 && n < 0.01) {
    // Meme tokens trade far below a cent. Keep enough decimals to stay
    // honest, and never print "$0." for a price that is not zero.
    const digits = Math.min(18, Math.ceil(-Math.log10(n)) + 3);
    const trimmed = n.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
    return trimmed === '0' ? `$${n.toExponential(2)}` : `$${trimmed}`;
  }
  return `$${n.toFixed(2)}`;
}

export function fmtPct(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return `${n.toFixed(1)}%`;
}

export function fmtNum(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toLocaleString('en-US');
}

/** Count words the way a Shorts script is counted: whitespace-separated tokens. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => w.length > 0).length;
}
