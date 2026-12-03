// What the input looks like while it is being typed.
//
// The check buttons already refuse an empty box, but a beginner pasting the
// wrong thing learns nothing from "no valid Solana mint address found". This
// reads the text without touching the network, so the UI can say "a link with
// an address inside" or "no Solana address in this text" as the user types.
// Pure: the self-test checks the wording against real inputs.

import { extractMints } from './mintinput';

export type ProbeKind = 'empty' | 'address' | 'link' | 'link-with-address' | 'no-address';

export interface Probe {
  kind: ProbeKind;
  /** The first Solana address found, when there is one. */
  address: string | null;
  /** One short line for the UI. */
  hint: string;
}

const LINK_RE = /^(https?:\/\/|www\.)\S+$/i;

export function probeInput(raw: string, mode: 'token' | 'wallet' | 'link'): Probe {
  const text = raw.trim();
  if (text === '') {
    const noun = mode === 'link' ? 'link' : mode === 'wallet' ? 'wallet address' : 'mint address';
    return { kind: 'empty', address: null, hint: `Paste a ${noun} to check.` };
  }
  if (mode === 'link') {
    return LINK_RE.test(text)
      ? { kind: 'link', address: null, hint: 'Looks like a link — Check reads the address, never the page.' }
      : { kind: 'no-address', address: null, hint: 'That does not look like a link. Start with https://' };
  }
  const address = extractMints(text)[0] ?? null;
  const looksLikeLink = /https?:\/\//i.test(text) || /\//.test(text);
  if (address != null) {
    return looksLikeLink
      ? {
          kind: 'link-with-address',
          address,
          hint: 'A link with an address inside — Check will try every address it finds.',
        }
      : { kind: 'address', address, hint: `Solana address found: ${address.slice(0, 4)}…${address.slice(-4)}` };
  }
  return looksLikeLink
    ? { kind: 'no-address', address: null, hint: 'This link has no Solana address in it.' }
    : {
        kind: 'no-address',
        address: null,
        hint:
          mode === 'wallet'
            ? 'No Solana address in this text. A wallet address is 32–44 characters.'
            : 'No Solana address in this text. A mint address is 32–44 characters.',
      };
}
