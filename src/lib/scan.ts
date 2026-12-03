// Token risk scan for CheckFirst (original implementation).
//
// Scoring model — 100 points, verified bands:
//   Mint Authority revoked ............ 20
//   Freeze Authority revoked .......... 20
//   Holder concentration (top-10) ..... 30
//   Liquidity & market ................ 30  (liquidity 15 + pair age 8 + 24h volume 7)
//   Token-2022 extension penalty ...... max -35, total never below 0
// Verdict: >=80 Safe, 50-79 Caution, <50 High Risk.
// Honest fail-safe: if holder data cannot be read, holders score a
// neutral 15/30 BUT the total is capped at 79 — a token is never
// shown as "Safe" while its distribution is unverified.

import { PublicKey } from '@solana/web3.js';
import { extractMints } from './mintinput';
import {
  simulateSell,
  fetchDexPair,
  fetchPairBaseMint,
  fetchRawAccount,
  fetchRugCheck,
  getLargestAccounts,
  getTokenAccountMint,
  getTokenSupplyRaw,
  readMint,
  type DexPair,
  type MintInfo,
  type ReadOptions,
  type RugCheckInfo,
} from './proxy';
import { supplyFromMint } from './supply';
import { SELL_NOT_RUN, type SellReport } from './sellquote';

export type Verdict = 'Safe' | 'Caution' | 'High Risk';

export interface HolderEntry {
  address: string;
  sharePct: number;
}

export interface TokenScan {
  mint: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  pairAgeDays: number | null;
  dexId: string | null;
  score: number;
  verdict: Verdict;
  capped: boolean;
  parts: {
    mint: number;
    freeze: number;
    holders: number;
    liquidity: number;
    liq: number;
    age: number;
    vol: number;
  };
  mintAuthorityRevoked: boolean;
  freezeAuthorityRevoked: boolean;
  top10SharePct: number | null;
  top1SharePct: number | null;
  holdersUnavailable: boolean;
  topHolders: HolderEntry[];
  /** The ten largest holders behind the score, for the bundle check. */
  top10Holders: HolderEntry[];
  /** Mint and freeze authority wallets, while they are still active. */
  mintAuthority: string | null;
  freezeAuthority: string | null;
  excluded: { pool: boolean; burn: boolean; exchange: boolean; poolChecked: boolean };
  token2022: { is2022: boolean; penalty: number; found: string[] } | null;
  sellable: boolean | null;
  /** The sell simulation: a buy quote, then a sell quote for exactly what
   *  that buy would return. Never a trade, and never a score input. */
  sell: SellReport;
  rugcheck: RugCheckInfo | null;
  reasons: string[];
  dexUrl: string | null;
  scannedAt: string;
}

// ---------- Input parsing ----------

// Addresses are found by ./mintinput: a raw mint, or every address in a
// pasted link. Which one really is the mint is decided by resolveMint()
// below, because a DexScreener link carries a PAIR address, not a token.

// ---------- Exclusions (pool vault / burn / exchange wallets) ----------

// Verified exchange wallets — an exchange holds tokens for thousands of
// users, so its balance is not a single whale.
const CEX_WALLETS: { exchange: string; address: string }[] = [
  { exchange: 'Binance', address: '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9' },
  { exchange: 'Binance', address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM' },
  { exchange: 'Coinbase', address: '9obNtb5GyUegcs3a1CbBkLuc5hEWynWfJC6gjz5uWQkE' },
  { exchange: 'OKX', address: '5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD' },
  { exchange: 'Kraken', address: 'FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5' },
  { exchange: 'Bybit', address: 'AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2' },
];

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
);
export const INCINERATOR = '1nc1nerator11111111111111111111111111111111';

/** Associated token account for (owner, mint). Pure PDA derivation. */
export function ataAddress(owner: string, mint: string): string {
  const [pda] = PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBytes(), TOKEN_PROGRAM_ID.toBytes(), new PublicKey(mint).toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return pda.toBase58();
}

// ---------- Token-2022 extensions ----------

// Extension type ids (Token-2022 TLV): 1 = Transfer Fee, 12 = Permanent
// Delegate, 14 = Transfer Hook. Penalties: -15 / -10 / -10, max -35.
const EXT_TRANSFER_FEE = 1;
const EXT_PERMANENT_DELEGATE = 12;
const EXT_TRANSFER_HOOK = 14;

/** Parse Token-2022 TLV extension types from raw mint account bytes.
 *  Base mint is 82 bytes; a 1-byte account-type discriminator (1 = Mint)
 *  sits at offset 165 (or 82), then TLV entries follow. Returns null
 *  when the layout cannot be recognised. */
function parseExtensions(data: Uint8Array): Set<number> | null {
  try {
    if (data.length === 82) return new Set<number>();
    if (data.length === 166 && data[165] === 1) return new Set<number>();
    if (data.length === 83 && data[82] === 1) return new Set<number>();
    let off: number;
    if (data.length > 166 && data[165] === 1) off = 166;
    else if (data.length > 83 && data[82] === 1) off = 83;
    else return null;
    const types = new Set<number>();
    while (off + 4 <= data.length) {
      const type = data[off] | (data[off + 1] << 8);
      const len = data[off + 2] | (data[off + 3] << 8);
      if (type === 0 && len === 0) break;
      types.add(type);
      off += 4 + len;
    }
    return types;
  } catch {
    return null;
  }
}

async function checkToken2022(
  mint: string,
  read: ReadOptions = {},
): Promise<{ is2022: boolean; penalty: number; found: string[] } | null> {
  const raw = await fetchRawAccount(mint, read);
  if (raw == null) return null;
  if (raw.owner === TOKEN_PROGRAM_ID.toBase58()) {
    return { is2022: false, penalty: 0, found: [] };
  }
  if (raw.owner !== TOKEN_2022_PROGRAM_ID.toBase58()) return null;
  const types = parseExtensions(raw.data);
  if (types == null) return null;
  let penalty = 0;
  const found: string[] = [];
  if (types.has(EXT_PERMANENT_DELEGATE)) {
    found.push('Permanent Delegate');
    penalty += 15;
  }
  if (types.has(EXT_TRANSFER_FEE)) {
    found.push('Transfer Fee');
    penalty += 10;
  }
  if (types.has(EXT_TRANSFER_HOOK)) {
    found.push('Transfer Hook');
    penalty += 10;
  }
  return { is2022: true, penalty, found };
}

// ---------- AMM pool vaults (holder exclusion) ----------

// Raydium AMM v4 pool state: base vault @336, quote vault @368,
// base mint @400, quote mint @432, LP mint @464 (min length 496).
// PumpSwap AMM pool state: base vault @139, quote vault @171,
// base mint @43, quote mint @75, LP mint @107 (min length 243).
interface PoolVaults {
  baseVault: string;
  quoteVault: string;
  baseMint: string;
  quoteMint: string;
  /** The pool's liquidity-token mint, for the lock proof. */
  lpMint: string;
}

function readPubkeyAt(data: Uint8Array, off: number): string {
  return new PublicKey(data.subarray(off, off + 32)).toBase58();
}

export async function readPoolVaults(
  pair: DexPair,
  read: ReadOptions = {},
): Promise<PoolVaults | null> {
  const raw = await fetchRawAccount(pair.pairAddress, read);
  if (raw == null) return null;
  const zero = '11111111111111111111111111111111';
  try {
    if (pair.dexId === 'raydium' && raw.data.length >= 496) {
      const v: PoolVaults = {
        baseVault: readPubkeyAt(raw.data, 336),
        quoteVault: readPubkeyAt(raw.data, 368),
        baseMint: readPubkeyAt(raw.data, 400),
        quoteMint: readPubkeyAt(raw.data, 432),
        lpMint: readPubkeyAt(raw.data, 464),
      };
      if (v.baseVault === zero) return null;
      if (v.baseMint !== pair.baseToken.address) return null;
      if (v.quoteMint !== pair.quoteToken.address) return null;
      return v;
    }
    if (pair.dexId === 'pumpswap' && raw.data.length >= 243) {
      const v: PoolVaults = {
        baseVault: readPubkeyAt(raw.data, 139),
        quoteVault: readPubkeyAt(raw.data, 171),
        baseMint: readPubkeyAt(raw.data, 43),
        quoteMint: readPubkeyAt(raw.data, 75),
        lpMint: readPubkeyAt(raw.data, 107),
      };
      if (v.baseVault === zero) return null;
      if (v.baseMint !== pair.baseToken.address) return null;
      if (v.quoteMint !== pair.quoteToken.address) return null;
      return v;
    }
  } catch {
    return null;
  }
  return null;
}

// ---------- Scoring ----------

function scoreConcentration(top10Pct: number | null, top1Pct: number | null): number {
  if (top10Pct == null) return 15; // neutral fail-safe, total capped at 79
  if (top1Pct != null && top1Pct > 50) return 0;
  if (top10Pct < 20) return 30;
  if (top10Pct < 30) return 24;
  if (top10Pct < 40) return 18;
  if (top10Pct < 50) return 10;
  if (top10Pct < 70) return 5;
  return 0;
}

function scoreLiquidityParts(
  liquidityUsd: number | null,
  pairAgeDays: number | null,
  volume24hUsd: number | null,
): { total: number; liq: number; age: number; vol: number } {
  let liq = 0;
  if (liquidityUsd != null) {
    if (liquidityUsd >= 1_000_000) liq = 15;
    else if (liquidityUsd >= 250_000) liq = 12;
    else if (liquidityUsd >= 50_000) liq = 8;
    else if (liquidityUsd >= 10_000) liq = 4;
  }
  let age = 0;
  if (pairAgeDays != null) {
    if (pairAgeDays >= 90) age = 8;
    else if (pairAgeDays >= 30) age = 6;
    else if (pairAgeDays >= 7) age = 3;
  }
  let vol = 0;
  if (volume24hUsd != null) {
    if (volume24hUsd >= 100_000) vol = 7;
    else if (volume24hUsd >= 10_000) vol = 5;
    else if (volume24hUsd >= 1_000) vol = 2;
  }
  return { total: liq + age + vol, liq, age, vol };
}

function verdictFor(score: number): Verdict {
  if (score >= 80) return 'Safe';
  if (score >= 50) return 'Caution';
  return 'High Risk';
}

// ---------- Main scan ----------

/** Read the mint and its market pair, trying every address in the input.
 *  A DexScreener link carries a PAIR address, not a mint, so when none of
 *  the addresses is a mint the pair is resolved through DexScreener. */
async function resolveMint(
  candidates: string[],
  read: ReadOptions,
): Promise<{ mint: string; data: MintInfo; pair: DexPair | null }> {
  let lastError: unknown = null;
  for (const candidate of candidates.slice(0, 4)) {
    try {
      const [data, pair] = await Promise.all([
        readMint(candidate, read),
        fetchDexPair(candidate, read).catch(() => null),
      ]);
      return { mint: candidate, data, pair };
    } catch (err) {
      lastError = err;
    }
  }
  for (const candidate of candidates.slice(0, 2)) {
    const mint = await fetchPairBaseMint(candidate);
    if (mint == null) continue;
    try {
      const [data, pair] = await Promise.all([
        readMint(mint, read),
        fetchDexPair(mint, read).catch(() => null),
      ]);
      return { mint, data, pair };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No valid Solana mint address found in your input.');
}

export interface ScanOptions {
  /** Skip the two reads that do not score anything: the Jupiter sell
   *  simulation and RugCheck. The wallet check uses this to score many tokens
   *  quickly — the 0-100 score is identical either way, because neither read
   *  is part of it. */
  light?: boolean;
  /** Ignore the two-minute cache: the user asked to check again. */
  fresh?: boolean;
  /** The user's cancel signal, so a new check drops the old requests. */
  signal?: AbortSignal | null;
}

export async function scanToken(input: string, options: ScanOptions = {}): Promise<TokenScan> {
  const candidates = extractMints(input);
  if (candidates.length === 0) {
    throw new Error('No valid Solana mint address found in your input.');
  }
  const read: ReadOptions = {
    fresh: options.fresh === true,
    signal: options.signal ?? null,
  };

  // 1) Mint account + market pair, in parallel. Every address in the
  //    input is tried until one of them really is a mint.
  const { mint, data: mintData, pair } = await resolveMint(candidates, read);

  // The mint answer already carries its own supply, so getTokenSupply would
  // spend a second request on the same account. A mint entry cached before
  // that field existed falls back to the separate read.
  const supplyRaw =
    supplyFromMint(mintData.supplyRaw) ??
    (await getTokenSupplyRaw(mint, read)) ??
    BigInt(Math.round(mintData.supplyUi * 10 ** mintData.decimals));

  // 2) Pool vault for the holder exclusion (best effort, Raydium +
  //    PumpSwap in v1; Orca/Meteora vaults are not derived yet).
  let poolVault: string | null = null;
  let poolChecked = false;
  if (pair != null && (pair.dexId === 'raydium' || pair.dexId === 'pumpswap')) {
    const vaults = await readPoolVaults(pair, read).catch(() => null);
    if (vaults != null) {
      poolChecked = true;
      const candidate =
        pair.baseToken.address === mint
          ? vaults.baseVault
          : pair.quoteToken.address === mint
            ? vaults.quoteVault
            : null;
      if (candidate != null) {
        const vaultMint = await getTokenAccountMint(candidate, read).catch(() => null);
        if (vaultMint === mint) poolVault = candidate;
      }
    }
  }

  // 3) Exclusions: pool vault, DexScreener pair account, incinerator
  //    (burned supply), and the exchanges' token accounts.
  let burnAta: string | null = null;
  let cexAtas: string[] = [];
  try {
    burnAta = ataAddress(INCINERATOR, mint);
  } catch {
    burnAta = null;
  }
  try {
    cexAtas = CEX_WALLETS.map((w) => ataAddress(w.address, mint));
  } catch {
    cexAtas = [];
  }
  const exclude = new Set(
    [poolVault, pair?.pairAddress ?? null, burnAta, ...cexAtas].filter(
      (a): a is string => a != null,
    ),
  );

  // 4) Holders + the sell simulation + Token-2022 + RugCheck, in parallel.
  //    The simulation is two read-only Jupiter quotes — nothing is signed.
  //    A light scan skips the two reads that do not score.
  const light = options.light === true;
  const [largest, sell, token2022, rugcheck] = await Promise.all([
    getLargestAccounts(mint, read),
    light
      ? Promise.resolve(SELL_NOT_RUN)
      : simulateSell(mint, mintData.decimals, read).catch((): SellReport => SELL_NOT_RUN),
    checkToken2022(mint, read).catch(() => null),
    light ? Promise.resolve(null) : fetchRugCheck(mint, read),
  ]);

  // Holder concentration (BigInt math so huge supplies stay exact).
  let top10SharePct: number | null = null;
  let top1SharePct: number | null = null;
  let topHolders: HolderEntry[] = [];
  let top10Holders: HolderEntry[] = [];
  let excludedMatched = new Set<string>();
  if (largest != null && supplyRaw > 0n) {
    excludedMatched = new Set(largest.filter((e) => exclude.has(e.address)).map((e) => e.address));
    const filtered = largest.filter((e) => !exclude.has(e.address));
    const top10Sum = filtered.slice(0, 10).reduce((s, a) => s + a.amount, 0n);
    const top1 = filtered[0]?.amount ?? 0n;
    // share in hundredths of a percent, then /100 — exact to 0.01%.
    top10SharePct = Number((top10Sum * 10000n) / supplyRaw) / 100;
    top1SharePct = Number((top1 * 10000n) / supplyRaw) / 100;
    topHolders = filtered.slice(0, 5).map((e) => ({
      address: e.address,
      sharePct: Number((e.amount * 10000n) / supplyRaw) / 100,
    }));
    top10Holders = filtered.slice(0, 10).map((e) => ({
      address: e.address,
      sharePct: Number((e.amount * 10000n) / supplyRaw) / 100,
    }));
  }
  const holdersUnavailable = top10SharePct == null;

  // 5) Score.
  const mintPts = mintData.mintAuthorityRevoked ? 20 : 0;
  const freezePts = mintData.freezeAuthorityRevoked ? 20 : 0;
  const concPts = scoreConcentration(top10SharePct, top1SharePct);
  const pairAgeDays =
    pair?.pairCreatedAt != null
      ? Math.max(0, (Date.now() - pair.pairCreatedAt) / 86_400_000)
      : null;
  const liqParts = scoreLiquidityParts(pair?.liquidityUsd ?? null, pairAgeDays, pair?.volume24hUsd ?? null);
  const penalty = token2022?.penalty ?? 0;
  const rawScore = Math.max(0, mintPts + freezePts + concPts + liqParts.total - penalty);
  const capped = holdersUnavailable;
  const score = capped ? Math.min(79, rawScore) : rawScore;
  const verdict = verdictFor(score);

  // 6) Plain-language reasons for lost points.
  const reasons: string[] = [];
  if (!mintData.mintAuthorityRevoked) {
    reasons.push('Mint authority is still active — the developer can mint new tokens at any time.');
  }
  if (!mintData.freezeAuthorityRevoked) {
    reasons.push('Freeze authority is still active — holder balances can be frozen by the developer.');
  }
  if (holdersUnavailable) {
    reasons.push('Holder data could not be read right now — distribution is unverified, so the score is capped at 79.');
  } else if (top1SharePct != null && top1SharePct > 50) {
    reasons.push(`One wallet holds ${top1SharePct.toFixed(1)}% of supply — most of it in one hand.`);
  } else if (top10SharePct != null && top10SharePct >= 30) {
    reasons.push(`The top-10 holders own ${top10SharePct.toFixed(1)}% of supply — distribution is fairly concentrated.`);
  }
  if (pair == null) {
    reasons.push('No market found on DexScreener — the token has no tracked liquidity yet.');
  } else {
    if (liqParts.liq < 15) {
      reasons.push(
        `Pool liquidity ${pair.liquidityUsd != null ? `$${pair.liquidityUsd.toLocaleString('en-US')}` : 'unknown'} — still thin for a token this busy.`,
      );
    }
    if (liqParts.vol < 7) {
      reasons.push('24h volume is still low — the market is not trading much yet.');
    }
    if (pairAgeDays != null && pairAgeDays < 7) {
      reasons.push('The pair is very new (under 7 days) — not battle-tested yet.');
    }
  }
  if (token2022 != null && token2022.is2022 && token2022.found.length > 0) {
    reasons.push(
      `This is a Token-2022 token with risky extensions: ${token2022.found.join(', ')} (−${penalty} points).`,
    );
  }
  if (sell.status === 'blocked') {
    reasons.push('A quoted sell returns nothing — a token that buys but cannot be sold is the classic honeypot.');
  } else if (sell.warning != null) {
    reasons.push(sell.warning);
  } else if (sell.status === 'no-quote') {
    reasons.push('The sell test got no sell quote, so sellability is unknown — not confirmed.');
  }
  if (reasons.length === 0) {
    reasons.push('No major red flags detected in this check.');
  }

  // Only a pair where this mint is the base token describes the token's own
  // name, price and market cap. A quote-side pair still gives valid pair
  // data (liquidity, volume, age), but its base token is a different asset.
  const own = pair != null && pair.mintIsBase ? pair : null;

  return {
    mint,
    name: own?.baseToken.name || 'Unknown',
    symbol: own?.baseToken.symbol || '???',
    priceUsd: own?.priceUsd ?? null,
    marketCapUsd: own?.marketCapUsd ?? null,
    liquidityUsd: pair?.liquidityUsd ?? null,
    volume24hUsd: pair?.volume24hUsd ?? null,
    pairAgeDays,
    dexId: pair?.dexId ?? null,
    score,
    verdict,
    capped,
    parts: {
      mint: mintPts,
      freeze: freezePts,
      holders: concPts,
      liquidity: liqParts.total,
      liq: liqParts.liq,
      age: liqParts.age,
      vol: liqParts.vol,
    },
    mintAuthorityRevoked: mintData.mintAuthorityRevoked,
    freezeAuthorityRevoked: mintData.freezeAuthorityRevoked,
    top10SharePct,
    top1SharePct,
    holdersUnavailable,
    topHolders,
    top10Holders,
    mintAuthority: mintData.mintAuthority,
    freezeAuthority: mintData.freezeAuthority,
    excluded: {
      pool: poolVault != null && excludedMatched.has(poolVault),
      burn: burnAta != null && excludedMatched.has(burnAta),
      exchange: cexAtas.some((a) => excludedMatched.has(a)),
      poolChecked,
    },
    token2022,
    sellable: sell.status === 'ok' ? true : sell.status === 'blocked' ? false : null,
    sell,
    rugcheck,
    reasons,
    dexUrl: pair != null ? `https://dexscreener.com/solana/${pair.pairAddress}` : null,
    scannedAt: new Date().toISOString(),
  };
}
