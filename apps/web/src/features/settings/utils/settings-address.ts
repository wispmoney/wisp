import {type ParsedLocation, redirect, useNavigate, useRouter} from '@tanstack/react-router';
import {useCallback} from 'react';

type Origin = {index: number; href: string};

declare module '@tanstack/react-router' {
  interface HistoryState {
    settings?: {from: Origin | null; afterList: boolean; afterSection?: boolean};
  }
}

export const SIGNING_IN = new Set([
  '/login',
  '/signup',
  '/reset-password',
  '/verify-email',
  '/verify-email-change',
  '/reminder-off',
]);

const isSettings = (pathname: string) =>
  pathname === '/settings' || pathname.startsWith('/settings/');

function originOf(shown: ParsedLocation | undefined): Origin | null {
  if (!shown || SIGNING_IN.has(shown.pathname.replace(/(.)\/$/, '$1'))) return null;
  if (isSettings(shown.pathname)) return shown.state.settings?.from ?? null;
  return {index: shown.state.__TSR_index, href: shown.href};
}

export function noteOrigin(location: ParsedLocation, shown: ParsedLocation | undefined) {
  if (location.state.settings) return;
  const settings = {from: originOf(shown), afterList: false};
  throw redirect({
    to: location.pathname as '/settings',
    search: true,
    state: (previous) => ({...previous, settings}),
    replace: true,
  });
}

export function useSettingsMoves() {
  const router = useRouter();
  const navigate = useNavigate();

  const leave = useCallback(() => {
    const {settings, __TSR_index: index} = router.history.location.state;
    const from = settings?.from;
    if (from && from.index < index) return router.history.go(from.index - index);
    void navigate({href: from?.href ?? '/', replace: true});
  }, [navigate, router]);

  const showList = useCallback(() => {
    if (router.history.location.state.settings?.afterList) return router.history.back();
    void navigate({to: '/settings', state: true, replace: true});
  }, [navigate, router]);

  return {leave, showList};
}
