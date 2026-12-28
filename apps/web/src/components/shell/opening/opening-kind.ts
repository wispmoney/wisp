const IN_APP = {
  '/': 'home',
  '/transactions': 'transactions',
  '/trends': 'trends',
  '/upcoming': 'upcoming',
  '/accounts': 'accounts',
  '/settings': 'settings',
} as const;
const OUTSIDE = {'/login': 'login', '/signup': 'signup'} as const;
const OTHER_IN_APP = ['/trends/', '/stats'];

type InApp = (typeof IN_APP)[keyof typeof IN_APP] | 'section' | 'app';
export type OpeningKind = InApp | (typeof OUTSIDE)[keyof typeof OUTSIDE];

function inAppKind(path: string, hasSearch: boolean): InApp | undefined {
  if (path in IN_APP) return hasSearch ? 'app' : IN_APP[path as keyof typeof IN_APP];
  if (path.startsWith('/settings/')) return 'section';
  return OTHER_IN_APP.some((start) => path.startsWith(start)) ? 'app' : undefined;
}

export function openingKind({
  path: asked,
  hasSearch,
  hasSavedAccount,
}: {
  path: string;
  hasSearch: boolean;
  hasSavedAccount: boolean;
}): OpeningKind | undefined {
  const path = asked.length > 1 && asked.endsWith('/') ? asked.slice(0, -1) : asked;
  const inApp = inAppKind(path, hasSearch);
  if (hasSavedAccount) return inApp;
  if (inApp) return 'login';
  return path in OUTSIDE ? OUTSIDE[path as keyof typeof OUTSIDE] : undefined;
}
