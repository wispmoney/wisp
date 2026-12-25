import {
  type LinkProps,
  type NavigateOptions,
  useLocation,
  useNavigate,
} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useRef} from 'react';

import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {HomeSearch} from '../utils/home-search';
import type {HomeSectionKey} from '../utils/section-layout';

type HomeOpener = {part: HomeSectionKey | 'spending' | 'balance' | 'title'; name: string};

declare module '@tanstack/react-router' {
  interface HistoryState {
    homeOpener?: HomeOpener;
  }
}

export type HomeLink = Pick<LinkProps, 'to' | 'params' | 'search'>;

export type OpenerLink = HomeLink & {
  'data-report-opener': string;
  onClick: (event: MouseEvent) => void;
};

export function useLeaveHome() {
  const navigate = useNavigate({from: '/'});
  return (homeOpener: HomeOpener, next: NavigateOptions, day?: string) =>
    void navigate({
      search: (previous) => (day ? {...previous, day} : previous),
      state: (previous) => ({...previous, homeOpener}),
      replace: true,
      resetScroll: false,
    }).then(() => navigate(next));
}

export function useHomeLinks(part: HomeOpener['part']) {
  const leave = useLeaveHome();
  return (name: string, link: HomeLink, day?: string): OpenerLink => ({
    ...link,
    'data-report-opener': name,
    onClick: (event) => {
      if (opensNewTab(event)) return;
      event.preventDefault();
      leave({part, name}, link, day);
    },
  });
}

const scopeOf = ({period, accounts}: HomeSearch) => JSON.stringify([period, accounts]);

const shownIn = (part: string, selector: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-home-part='${part}'] ${selector}, [data-home-part='${part}']${selector}`,
    ),
  ].find(isShown);

export function useFocusOpener(search: HomeSearch) {
  const {key, opener, entry} = useLocation({
    select: (location) => ({
      key: location.state.__TSR_key,
      opener: location.state.homeOpener,
      entry: scopeOf(location.search as HomeSearch),
    }),
  });
  const shows = scopeOf(search);
  const restored = useRef<string | undefined>(undefined);
  useEffect(() => {
    const movedOn = () => (restored.current = key);
    document.addEventListener('focusin', movedOn);
    return () => document.removeEventListener('focusin', movedOn);
  }, [key]);
  useEffect(() => {
    if (!opener || restored.current === key || entry !== shows) return;
    const target =
      shownIn(opener.part, `[data-report-opener='${CSS.escape(opener.name)}']`) ??
      shownIn(opener.part, '[data-retry]');
    if (!target) return;
    restored.current = key;
    target.focus({preventScroll: true});
  });
}
