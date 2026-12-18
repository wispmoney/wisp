import {
  type AnyRouter,
  type ParsedLocation,
  lazyRouteComponent,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import {useEffect} from 'react';

import {isMobileScreen} from '@/hooks/use-is-mobile';

import {SETTINGS_SECTION_KEYS, type SettingsSectionKey} from '../sections';

let appShown = false;

export const useNoteAppShown = () =>
  useEffect(() => {
    appShown = true;
  }, []);

export const opensWithPage = () => !appShown;

export type SettingsView = SettingsSectionKey | 'index';

declare module '@tanstack/react-router' {
  interface HistoryState {
    settingsOver?: boolean;
  }
}

const isView = (value: unknown): value is SettingsView =>
  value === 'index' || SETTINGS_SECTION_KEYS.includes(value as SettingsSectionKey);

export function validateSettingsSearch(search: Record<string, unknown>): {settings?: SettingsView} {
  return isView(search.settings) ? {settings: search.settings} : {};
}

// The router's loader reloads the page when a deploy has removed a chunk, as route chunks do.
export const SettingsDialog = lazyRouteComponent(
  () => import('@/features/settings/components/settings-dialog'),
  'SettingsDialog',
);
export const SettingsSectionContent = lazyRouteComponent(
  () => import('@/features/settings/components/settings-section-content'),
  'SettingsSectionContent',
);

export function preloadSettings({pathname, search}: Pick<ParsedLocation, 'pathname' | 'search'>) {
  const view = validateSettingsSearch(search).settings ?? viewAt(pathname);
  if (!view) return;
  return Promise.all([
    SettingsDialog.preload?.(),
    (view !== 'index' || !isMobileScreen()) && SettingsSectionContent.preload?.(),
  ]);
}

export const settingsAddress = (view: SettingsView) =>
  view === 'index' ? ('/settings' as const) : (`/settings/${view}` as const);

function viewAt(pathname: string): SettingsView | undefined {
  const path = pathname.replace(/\/$/, '');
  if (path === '/settings') return 'index';
  if (path === '/settings/account') return 'profile';
  const key = path.slice('/settings/'.length);
  return isView(key) && key !== 'index' ? key : undefined;
}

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

export function trackSettingsBackground(router: {subscribe: AnyRouter['subscribe']}) {
  router.subscribe('onResolved', ({toLocation}) => {
    lastPage = toLocation;
  });
}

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

export function useSettingsView() {
  return useLocation({select: (location) => validateSettingsSearch(location.search).settings});
}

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
