const IN_APP = {
  '/': 'home',
  '/transactions': 'transactions',
  '/trends': 'trends',
  '/upcoming': 'upcoming',
  '/accounts': 'accounts',
  '/settings': 'settings',
} as const;
const ACCESS = {'/login': 'login', '/signup': 'signup', '/reset-password': 'reset'} as const;
const DOCUMENTS = ['/help', '/privacy', '/terms'];

const OUTSIDE = [
  'login',
  'signup',
  'reset',
  'link',
  'demo',
  'addData',
  'setup',
  'step',
  'document',
] as const;
export type Outside = (typeof OUTSIDE)[number];
export type InApp = (typeof IN_APP)[keyof typeof IN_APP] | 'section' | 'app';
export type OpeningKind = InApp | Outside;

export const isOutside = (kind: OpeningKind): kind is Outside =>
  (OUTSIDE as readonly string[]).includes(kind);

const isKey = <Of extends object>(of: Of, key: PropertyKey): key is keyof Of => key in of;

const withoutSlash = (path: string) =>
  path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

export const isGuess = (path: string, kind: OpeningKind) =>
  kind === 'login' && withoutSlash(path) !== '/login';

export function openingKind({
  path: asked,
  hasSearch,
  hasSavedAccount,
  isInSetup,
}: {
  path: string;
  hasSearch: boolean;
  hasSavedAccount: boolean;
  isInSetup: boolean;
}): OpeningKind {
  const path = withoutSlash(asked);
  if (path === '/verify-email') return 'link';
  if (path === '/demo') return 'demo';
  if (!hasSavedAccount) {
    if (path === '/reminder-off') return 'link';
    if (DOCUMENTS.includes(path)) return 'document';
    return isKey(ACCESS, path) ? ACCESS[path] : 'login';
  }
  if (path === '/add-data' && !hasSearch) return isInSetup ? 'setup' : 'addData';
  if (path === '/add-data' || path === '/import') return 'step';
  if (path.startsWith('/settings/')) return 'section';
  return isKey(IN_APP, path) && !hasSearch ? IN_APP[path] : 'app';
}
