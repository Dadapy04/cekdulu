// Reading a token account's approval out of one jsonParsed answer.
//
// Pure and dependency-free on purpose: the offline self-test can check it, and
// both answers the app uses have this shape — `getAccountInfo` for one account
// and `getMultipleAccounts` for a batch of up to 100. The batch is what lets a
// wallet with dozens of tokens be covered completely; the single read is the
// fallback when the batch method is not available yet.

export interface ApprovalRead {
  /** The address the balance is approved to, or null. */
  delegate: string | null;
  /** How much that address can move, in token units; null for unlimited. */
  delegatedAmount: number | null;
  /** The delegated amount in base units, exactly as the RPC answered it —
   *  null when the answer carried no delegated amount, or it was not a
   *  digit string. A delegate with a null raw amount is unparseable, not
   *  unlimited: the card says "unknown amount", never "whole balance". */
  delegatedRaw: string | null;
  /** True when another address can close the account, taking its rent. */
  closable: boolean;
}

/** One jsonParsed token-account answer → its approval. Null when the answer is
 *  not a token account, which is "unreadable", never "no approval". */
export function readApprovalEntry(value: unknown): ApprovalRead | null {
  if (value == null || typeof value !== 'object') return null;
  const data = (value as { data?: unknown }).data;
  if (data == null || typeof data !== 'object' || Array.isArray(data)) return null;
  const parsed = (data as { parsed?: unknown }).parsed;
  if (parsed == null || typeof parsed !== 'object') return null;
  // A mint answer is not a token account: reading it as "no approval" would
  // call an unreadable account safe.
  if ((parsed as { type?: unknown }).type !== 'account') return null;
  const info = (parsed as { info?: unknown }).info;
  if (info == null || typeof info !== 'object') return null;

  const i = info as {
    owner?: unknown;
    delegate?: unknown;
    closeAuthority?: unknown;
    tokenAmount?: { decimals?: unknown };
    delegatedAmount?: { amount?: unknown };
  };
  const accountOwner = typeof i.owner === 'string' ? i.owner : null;
  const delegate = typeof i.delegate === 'string' ? i.delegate : null;
  const closeAuthority = typeof i.closeAuthority === 'string' ? i.closeAuthority : null;
  const decimals = i.tokenAmount?.decimals;
  const raw = i.delegatedAmount?.amount;
  const delegatedRaw =
    delegate != null && typeof raw === 'string' && /^[0-9]+$/.test(raw) ? raw : null;
  const delegatedAmount =
    delegatedRaw != null && typeof decimals === 'number'
      ? Number(delegatedRaw) / 10 ** decimals
      : null;

  return {
    delegate,
    delegatedAmount,
    delegatedRaw,
    // A close authority equal to the account's own owner closes nothing new.
    closable: closeAuthority != null && closeAuthority !== accountOwner,
  };
}

/** A getMultipleAccounts answer → one entry per requested address, in the same
 *  order. A slot that did not answer stays null, so an approval is never
 *  paired with the wrong token account. */
export function readApprovalAnswers(value: unknown): (ApprovalRead | null)[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((entry) => readApprovalEntry(entry));
}
