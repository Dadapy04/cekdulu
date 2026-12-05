// Finding a token from a name, a ticker, or an address.
//
// Most beginners know a token's name, not its contract address — and most of
// them are not on Solana at all. This turns what is typed into one of three
// things: a Solana mint, an EVM address, or a search query, then ranks what
// DexScreener answers so one clear match can be checked directly and several
// good ones become a picker instead of a guess.
//
// DexScreener names a chain with a string ("solana", "ethereum", "bsc", …), so
// the chain is kept as that string and mapped where a number is needed.
// Pure: the offline self-test checks the classification, the ranking and the
// picker rule.

import { isBase58Pubkey } from './mintinput';

/** The chains the SCORED quick check can read, by DexScreener's chain id.
 *  Each chain names its facts source, verified live against that source —
 *  a chain id is never guessed, because the wrong id would read another
 *  chain.
 *
 *  honeypot.is reads Ethereum, BSC and Base. It answers 400 "Invalid chain"
 *  for Polygon, Optimism, Arbitrum, Avalanche, Fantom and Sonic, so those
 *  go through GoPlus token_security instead (keyless, CORS-open, verified
 *  live). A GoPlus record with no honeypot verdict is unreadable, never
 *  clean — see parseGoPlus. Base is covered by honeypot.is; GoPlus returns
 *  an empty result for it. */
export const EVM_CHAINS: Record<
  string,
  { id: number; label: string; source: 'honeypot' | 'goplus' }
> = {
  ethereum: { id: 1, label: 'Ethereum', source: 'honeypot' },
  bsc: { id: 56, label: 'BSC', source: 'honeypot' },
  base: { id: 8453, label: 'Base', source: 'honeypot' },
  polygon: { id: 137, label: 'Polygon', source: 'goplus' },
  optimism: { id: 10, label: 'Optimism', source: 'goplus' },
  arbitrum: { id: 42161, label: 'Arbitrum', source: 'goplus' },
  avalanche: { id: 43114, label: 'Avalanche', source: 'goplus' },
  fantom: { id: 250, label: 'Fantom', source: 'goplus' },
  sonic: { id: 146, label: 'Sonic', source: 'goplus' },
};

/** Readable names for the chains DexScreener reports. Labels only: a chain
 *  missing from here still works (its slug is shown) and a wrong label can
 *  never affect a check, because no chain id is taken from this map. */
const CHAIN_LABELS: Record<string, string> = {
  solana: 'Solana',
  ethereum: 'Ethereum',
  eth: 'Ethereum',
  bsc: 'BSC',
  bnb: 'BSC',
  base: 'Base',
  arbitrum: 'Arbitrum',
  polygon: 'Polygon',
  'polygon-zkevm': 'Polygon zkEVM',
  polygon_zkevm: 'Polygon zkEVM',
  optimism: 'Optimism',
  op: 'Optimism',
  avalanche: 'Avalanche',
  fantom: 'Fantom',
  sonic: 'Sonic',
  cronos: 'Cronos',
  gnosis: 'Gnosis',
  xdai: 'Gnosis',
  celo: 'Celo',
  moonbeam: 'Moonbeam',
  moonriver: 'Moonriver',
  metis: 'Metis',
  mantle: 'Mantle',
  blast: 'Blast',
  linea: 'Linea',
  scroll: 'Scroll',
  zksync: 'zkSync',
  era: 'zkSync',
  mode: 'Mode',
  sei: 'Sei',
  seiv2: 'Sei',
  berachain: 'Berachain',
  unichain: 'Unichain',
  worldchain: 'World Chain',
  hyperevm: 'HyperEVM',
  plasma: 'Plasma',
  apechain: 'ApeChain',
  soneium: 'Soneium',
  ink: 'Ink',
  bob: 'BOB',
  taiko: 'Taiko',
  zora: 'Zora',
  manta: 'Manta Pacific',
  opbnb: 'opBNB',
  aurora: 'Aurora',
  harmony: 'Harmony',
  core: 'Core',
  dogechain: 'Dogechain',
  kava: 'Kava',
  pulsechain: 'PulseChain',
  telos: 'Telos',
  fraxtal: 'Fraxtal',
  katana: 'Katana',
  monad: 'Monad',
  shape: 'Shape',
  cyber: 'Cyber',
  redstone: 'Redstone',
  tron: 'Tron',
  near: 'Near',
  sui: 'Sui',
  aptos: 'Aptos',
  ton: 'TON',
  stellar: 'Stellar',
  injective: 'Injective',
  osmosis: 'Osmosis',
};

export function chainLabel(chain: string): string {
  const key = chain.toLowerCase();
  return EVM_CHAINS[key]?.label ?? CHAIN_LABELS[key] ?? chain;
}

/** True when the scored honeypot quick check can read this chain. Every
 *  other chain still gets its DexScreener market basics, never an error. */
export function isScoredChain(chain: string): boolean {
  return EVM_CHAINS[chain.toLowerCase()] != null;
}

export type TokenInput =
  | { kind: 'empty' }
  | { kind: 'solana'; value: string }
  | { kind: 'evm'; value: string }
  | { kind: 'search'; query: string };

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;

/** The key a token is folded under. An EVM address is hex, and the same token
 *  in any letter case, so it is lowercased. A Solana address is base58, where
 *  letter case is part of the address, so it is kept exactly. A base58 address
 *  never starts with "0" (that digit is not in the alphabet), so "0x" is safe
 *  as the EVM marker. */
export function tokenKey(address: string): string {
  return /^0x/i.test(address) ? address.toLowerCase() : address;
}

/** True when two addresses name the same token — case-insensitive for EVM,
 *  exact for Solana. */
export function sameAddress(a: string, b: string): boolean {
  return tokenKey(a) === tokenKey(b);
}

/** A number from either shape an API may answer it in, or null. */
const num = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?[0-9]+(\.[0-9]+)?$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
};

export function classifyInput(raw: string): TokenInput {
  const text = raw.trim();
  if (text === '') return { kind: 'empty' };
  if (EVM_RE.test(text)) return { kind: 'evm', value: text.toLowerCase() };
  if (isBase58Pubkey(text)) return { kind: 'solana', value: text };
  return { kind: 'search', query: text };
}

export interface SearchRow {
  /** DexScreener's chain id, kept as the string it answers. */
  chain: string;
  chainLabel: string;
  dexId: string;
  /** The base token's contract address. */
  address: string;
  symbol: string;
  name: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  /** DexScreener's market cap for the pair (falls back to fdv upstream);
   *  null when the pair answers neither — never guessed. */
  marketCapUsd: number | null;
  pairCreatedAt: number | null;
  pairAddress: string;
  /** Set by the CoinGecko canonical lookup: this row is the contract
   *  address the canonical registry names for the token, not a search hit.
   *  The registry is the direct answer to "which token do people mean",
   *  so it outranks a search hit's volume. */
  canonical?: boolean;
  /** Set by aggregateByToken: the earliest pair the token has, and how many
   *  pairs answered. A copycat is new and trades on one pair; the token people
   *  mean is old and everywhere. */
  oldestPairAt?: number | null;
  pairCount?: number;
}

/** Read DexScreener's search answer. Anything unreadable is dropped instead of
 *  being guessed at, so a match is only ever a token DexScreener named. */
export function parseSearchRows(json: unknown): SearchRow[] {
  if (json == null || typeof json !== 'object') return [];
  const pairs = (json as { pairs?: unknown }).pairs;
  if (!Array.isArray(pairs)) return [];
  const out: SearchRow[] = [];
  for (const entry of pairs) {
    if (entry == null || typeof entry !== 'object') continue;
    const pair = entry as Record<string, unknown>;
    const chain = typeof pair.chainId === 'string' ? pair.chainId : null;
    if (chain == null) continue;
    const base = pair.baseToken as
      | { address?: unknown; symbol?: unknown; name?: unknown }
      | undefined;
    const address = typeof base?.address === 'string' ? base.address : null;
    if (address == null) continue;
    const liquidity = (pair.liquidity as { usd?: unknown } | undefined)?.usd;
    const volume = (pair.volume as { h24?: unknown } | undefined)?.h24;
    out.push({
      chain,
      chainLabel: chainLabel(chain),
      dexId: typeof pair.dexId === 'string' ? pair.dexId : '',
      address,
      symbol: typeof base?.symbol === 'string' ? base.symbol : '???',
      name: typeof base?.name === 'string' ? base.name : 'Unknown',
      liquidityUsd: num(liquidity),
      volume24hUsd: num(volume),
      priceUsd: num(pair.priceUsd),
      marketCapUsd: num(pair.marketCap) ?? num(pair.fdv),
      pairCreatedAt: num(pair.pairCreatedAt),
      pairAddress: typeof pair.pairAddress === 'string' ? pair.pairAddress : '',
    });
  }
  return out;
}

/** Fold a token's pairs into a single row before ranking.
 *
 *  DexScreener answers per PAIR, so a copycat with one deep pool used to
 *  outrank the real token whose liquidity is spread over many pools — typing
 *  "BONK" offered the $1.7M impostor first and the real token second. Summing
 *  liquidity and 24h volume per token fixes the order, while the deepest
 *  pair's identity and creation time are kept.
 *
 *  The fold key is the token address alone, not chain + address: the same
 *  token on another chain is still the same token, so it folds in too and is
 *  offered once, checked on its deepest pair. A different address on another
 *  chain — USDC on Ethereum vs Base — still gets its own row, so a shared
 *  ticker becomes a picker instead of a silent guess. Pure. */
export function aggregateByToken(rows: SearchRow[]): SearchRow[] {
  const byKey = new Map<string, SearchRow>();
  const add = (a: number | null, b: number | null): number | null =>
    a == null && b == null ? null : (a ?? 0) + (b ?? 0);
  const earliest = (a: number | null | undefined, b: number | null | undefined): number | null => {
    if (a == null) return b ?? null;
    if (b == null) return a;
    return Math.min(a, b);
  };
  for (const row of rows) {
    const key = tokenKey(row.address);
    const seen = byKey.get(key);
    if (seen == null) {
      byKey.set(key, { ...row, oldestPairAt: row.pairCreatedAt, pairCount: 1 });
      continue;
    }
    const deeper = (row.liquidityUsd ?? 0) > (seen.liquidityUsd ?? 0) ? row : seen;
    byKey.set(key, {
      ...deeper,
      liquidityUsd: add(seen.liquidityUsd, row.liquidityUsd),
      volume24hUsd: add(seen.volume24hUsd, row.volume24hUsd),
      oldestPairAt: earliest(seen.oldestPairAt, row.pairCreatedAt),
      pairCount: (seen.pairCount ?? 1) + 1,
      canonical: seen.canonical === true || row.canonical === true,
    });
  }
  return [...byKey.values()];
}

/** "2 days old" / "3 years old", for the picker row. Null when unknown. */
export type AgeKind = 'lessDay' | 'day' | 'days' | 'months' | 'year' | 'years';

/** The English wording, kept as the default so callers that pass no
 *  formatter — and the tests — keep the exact strings they had. */
const defaultAgeLabel = (kind: AgeKind, n: number): string =>
  kind === 'lessDay'
    ? 'less than a day old'
    : kind === 'day'
      ? '1 day old'
      : kind === 'days'
        ? `${n} days old`
        : kind === 'months'
          ? `${n} months old`
          : kind === 'year'
            ? '1 year old'
            : `${n} years old`;

export function rowAgeLabel(
  pairCreatedAt: number | null | undefined,
  now = Date.now(),
  format: (kind: AgeKind, n: number) => string = defaultAgeLabel,
): string | null {
  if (pairCreatedAt == null || !Number.isFinite(pairCreatedAt)) return null;
  const days = Math.max(0, Math.floor((now - pairCreatedAt) / 86_400_000));
  if (days < 1) return format('lessDay', 0);
  if (days === 1) return format('day', 1);
  if (days < 60) return format('days', days);
  const years = Math.floor(days / 365);
  if (years < 1) return format('months', Math.floor(days / 30));
  return format(years === 1 ? 'year' : 'years', years);
}

/** How well one row answers the query: 0 is the exact ticker, 3 is only a
 *  loose match. Ties are broken by liquidity, never by chance. */
export type MatchTier = 0 | 1 | 2 | 3;

export interface RankedMatch extends SearchRow {
  tier: MatchTier;
}

/** Rank matches: exact ticker first, then exact name, then a name that really
 *  contains the query, then everything else — and inside a tier, the token
 *  the canonical registry names first. Volume alone let an obscure chain's
 *  USDC outrank the Ethereum one people mean ($187M of HyperEVM volume
 *  against $131M), so the registry answer breaks the tie before volume
 *  does; volume and age still order the rest. The same token is offered
 *  once, with its pairs folded together. Pure. */
export function rankMatches(rows: SearchRow[], query: string): RankedMatch[] {
  const q = query.trim().toLowerCase();
  const ranked: RankedMatch[] = [];
  for (const row of aggregateByToken(rows)) {
    const symbol = row.symbol.toLowerCase();
    const name = row.name.toLowerCase();
    const tier: MatchTier =
      symbol === q
        ? 0
        : name === q
          ? 1
          : q.length >= 3 && (name.includes(q) || symbol.includes(q))
            ? 2
            : 3;
    ranked.push({ ...row, tier });
  }
  // Liquidity alone cannot tell a real token from a copycat: live, a two-day-old
  // impostor carried DexScreener's $49M pair figure against $1 of 24h volume,
  // and outranked the real token with its $700K. Trading volume is what makes a
  // token "the one people mean"; age breaks the remaining ties, because a
  // copycat is by definition new.
  const age = (row: RankedMatch): number => row.oldestPairAt ?? Number.MAX_SAFE_INTEGER;
  const canonical = (row: RankedMatch): number => (row.canonical === true ? 0 : 1);
  return ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      canonical(a) - canonical(b) ||
      (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0) ||
      age(a) - age(b) ||
      (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0),
  );
}

/** Nothing, exactly one clear winner, or a picker of up to five. A shared
 *  ticker (USDC on four chains) is a picker, never a silent guess. */
export type Pick =
  | { kind: 'none' }
  | { kind: 'single'; match: RankedMatch }
  | { kind: 'pick'; options: RankedMatch[] };

export function pickMatch(ranked: RankedMatch[]): Pick {
  if (ranked.length === 0) return { kind: 'none' };
  const tier = ranked[0].tier;
  const best = ranked.filter((row) => row.tier === tier);
  if (best.length === 1) return { kind: 'single', match: best[0] };
  return { kind: 'pick', options: best.slice(0, 5) };
}
