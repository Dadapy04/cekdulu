// The four risk lessons on the Learn tab.
//
// Written for someone who has never used crypto: short sentences, and every term
// of jargon explained in the same line. Every example is generic — no invented
// project name, date or amount — and nothing here is advice to buy or sell.
//
// The content is data only, so the offline self-test can check that each lesson
// is complete and that its "Check first" links open a tab that really exists.

import type { TabId } from './tabs';

export interface LessonAction {
  label: string;
  tab: TabId;
  /** The sub-view to open, for the tab that has two (Check Token): a link
   *  about approvals must land on the wallet check, not on the token form. */
  mode?: 'token' | 'wallet';
}

export interface Lesson {
  id: string;
  title: string;
  /** How the trap works, 3 or 4 short steps. */
  steps: string[];
  /** One generic example, with no invented names, dates or amounts. */
  example: string;
  /** One thing most people only learn after the money is gone. */
  unknown: string;
  /** The one sentence the brief asks some lessons to leave behind. */
  rule?: string;
  /** Where "Check first" sends the reader. */
  actions: LessonAction[];
}

export const LESSONS: Lesson[] = [
  {
    id: 'drainer',
    title: 'One signature can empty your wallet',
    steps: [
      'A post or a message promises a free mint or an airdrop. It looks like a friend or a project you have heard of.',
      'The link opens a site that copies the real project: the same logo, the same wording, a slightly different address.',
      'It asks you to connect your wallet, then to sign. A "signature" here is not just a login: it can approve another address to move your tokens.',
      'Nothing happens at first. Hours or days later your tokens and NFTs are moved away, without asking you again.',
    ],
    example:
      'A "free mint" link in a chat. You connect and sign what looks like a login. A week later the tokens in that wallet are gone, and the site no longer exists.',
    unknown:
      'The approval you signed does not expire on its own. It stays active until you revoke it, and the thief often waits days or weeks — until you have stopped watching — before moving anything. Revoke the approvals you no longer use.',
    rule: 'A real project never asks for your seed phrase.',
    actions: [
      { label: 'Check a link before you sign', tab: 'link' },
      { label: 'See what your wallet approved', tab: 'token', mode: 'wallet' },
    ],
  },
  {
    id: 'rug',
    title: 'The rug pull: when the liquidity disappears',
    steps: [
      'A new token gets a trading pool, so anyone can buy it. The pool is the money that buyers and sellers trade against.',
      'The creator keeps most of the supply, or keeps the keys that control the pool.',
      'The creator removes the pool, or prints a huge amount of new tokens and sells them.',
      'The price falls to almost nothing, and nobody can sell for anything.',
    ],
    example:
      'A new token pumps on a social post. Many people buy. The pool is emptied in one transaction, the price falls to almost zero, and everyone still holding is stuck.',
    unknown:
      'Locked liquidity does not stop a rug pull. If the creator kept the power to mint (to create new tokens), they can print more and sell them even while the pool is locked. A lock that unlocks tomorrow is also not a lock.',
    actions: [{ label: 'Check a token before you buy', tab: 'token', mode: 'token' }],
  },
  {
    id: 'phishing',
    title: 'The fake airdrop link',
    steps: [
      'A post or an account copies a real project and announces free tokens.',
      'The link goes to a lookalike site: a different ending on the address, a hyphen added, or an extra word in front.',
      'It asks you to connect and sign, or to type your seed phrase — the secret words that restore a wallet.',
      'Typing those words hands over the whole wallet, and connecting your wallet is enough for the signature trick in lesson one.',
    ],
    example:
      'A message claims you won tokens. The link looks almost like the real site. It asks for a "recovery phrase" to release the prize.',
    unknown:
      'Connecting your wallet is not the step that steals money — the signature is. A signing request can look like a simple login, but it can be a transfer approval in disguise. If you cannot explain in one sentence what you are signing, do not sign it. And no real airdrop ever asks for your seed phrase — a site that asks for it is not giving you tokens, it is taking your wallet.',
    rule: 'No real airdrop ever asks for a seed phrase.',
    actions: [{ label: 'Check a link before you open it', tab: 'link' }],
  },
  {
    id: 'honeypot',
    title: 'The honeypot: you can buy, but you cannot sell',
    steps: [
      'The token contract blocks selling, or takes almost all of the money when you sell.',
      'The price chart only goes up, because nobody can sell.',
      'Buyers are stuck holding a token they cannot sell for anything.',
    ],
    example:
      'A token whose chart never falls. Buyers are excited until they try to sell, and the sale returns almost nothing.',
    unknown:
      'A honeypot chart looks perfect — always green — because nobody can sell. A token whose price never falls, and where no one seems to be selling, is a warning sign, not a winner. Some honeypots even let only the creator\'s own wallets sell.',
    actions: [{ label: 'Check a token before you buy', tab: 'token', mode: 'token' }],
  },
];
