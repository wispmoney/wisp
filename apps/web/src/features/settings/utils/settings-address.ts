import {
  type AnyRouter,
  type ParsedLocation,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';

import {isMobileScreen} from '@/hooks/use-is-mobile';

import {SETTINGS_SECTION_KEYS, type SettingsSectionKey} from '../sections';

/** What Settings shows: a section, or on phones the section list it opens on. */
export type SettingsView = SettingsSectionKey | 'index';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Settings was opened over a page of the app, whose own entry sits just before this one. */
    settingsOver?: boolean;
  }
}

const isView = (value: unknown): value is SettingsView =>
  value === 'index' || SETTINGS_SECTION_KEYS.includes(value as SettingsSectionKey);

/**
 * Settings opens over a page as `?settings=<view>` on that page's own address, masked as `/settings/<section>`, so
 * the page stays rendered underneath while the address bar shows Settings.
 */
export function validateSettingsSearch(search: Record<string, unknown>): {settings?: SettingsView} {
  return isView(search.settings) ? {settings: search.settings} : {};
}

export const loadSettingsDialog = () => import('@/features/settings/components/settings-dialog');
export const loadSettingsSectionContent = () =>
  import('@/features/settings/components/settings-section-content');

export const settingsAddress = (view: SettingsView) =>
  view === 'index' ? ('/settings' as const) : (`/settings/${view}` as const);

function viewAt(pathname: string): SettingsView | undefined {
  const path = pathname.replace(/\/$/, '');
  if (path === '/settings') return 'index';
  // Old links and bookmarks still open this address.
  if (path === '/settings/account') return 'profile';
  const key = path.slice('/settings/'.length);
  return isView(key) && key !== 'index' ? key : undefined;
}

/** Pages Settings never opens over: the documents, and the pages outside the app. It opens over Home instead. */
const OVER_HOME = new Set([
  '/privacy',
  '/terms',
  '/login',
  '/signup',
  '/reset-password',
  '/verify-email',
  '/verify-email-change',
  '/reminder-off',
]);

let lastPage: ParsedLocation | undefined;

/** Remembers the page the owner is on, for a link to Settings to open over. */
export function trackSettingsBackground(router: {subscribe: AnyRouter['subscribe']}) {
  router.subscribe('onResolved', ({toLocation}) => {
    lastPage = toLocation;
  });
}

/**
 * A `/settings/<section>` address opens Settings over the page the owner was on, or over Home when there is none:
 * a new tab, a reload, an email's link, or a document page. A phone's Settings covers the whole screen, so with no
 * page of the owner's it stays on its own address, and Home loads only once Settings closes.
 */
export function openSettingsOverPage(location: ParsedLocation) {
  const view = viewAt(location.pathname);
  if (!view || validateSettingsSearch(location.search).settings) return;
  const page =
    lastPage && !OVER_HOME.has(lastPage.pathname.replace(/(.)\/$/, '$1')) ? lastPage : undefined;
  throw redirect({
    to: (page?.pathname ?? (isMobileScreen() ? '/settings' : '/')) as '/',
    search: {...page?.search, settings: view},
    mask: {to: settingsAddress(view)},
    state: {settingsOver: page !== undefined},
    replace: true,
    resetScroll: false,
  });
}

/** The Settings view open over the current page, if any. */
export function useSettingsView() {
  return useLocation({select: (location) => validateSettingsSearch(location.search).settings});
}

/** Switches Settings to another view in place: Back closes Settings rather than walking through sections. */
export function useShowSettings() {
  const navigate = useNavigate();
  return (view: SettingsView) =>
    void navigate({
      to: '.',
      search: (previous: Record<string, unknown>) => ({...previous, settings: view}),
      mask: {to: settingsAddress(view)},
      state: (previous) => previous,
      replace: true,
      resetScroll: false,
    });
}

/** Returns to the page under Settings and its address. */
export function useCloseSettings() {
  const router = useRouter();
  const navigate = useNavigate();
  const openedOverPage = useLocation({select: (location) => location.state.settingsOver === true});
  const onSettingsAddress = useLocation({
    select: (location) => viewAt(location.pathname) !== undefined,
  });
  return () => {
    if (openedOverPage) return router.history.back();
    void navigate({
      to: onSettingsAddress ? '/' : '.',
      search: ({settings: _open, ...rest}: Record<string, unknown>) => rest,
      replace: true,
      resetScroll: false,
    });
  };
}
