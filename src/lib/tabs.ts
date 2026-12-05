// The tab bar, kept out of the component so the lessons (and the offline
// self-test) can check that every "Check first" link points at a real tab.

export type TabId = 'token' | 'link' | 'content' | 'learn' | 'explore';

export const TABS: { id: TabId; label: string }[] = [
  { id: 'token', label: 'Check Token' },
  { id: 'link', label: 'Check Link' },
  { id: 'content', label: 'Make Content' },
  { id: 'learn', label: 'Learn' },
  { id: 'explore', label: 'Explore' },
];

export function isTabId(value: string): value is TabId {
  return TABS.some((tab) => tab.id === value);
}
