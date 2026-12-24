import {type LinkProps, useLocation, useNavigate} from '@tanstack/react-router';
import {type MouseEvent, type RefObject, useEffect, useRef} from 'react';

import {opensNewTab} from '@/utils/opens-new-tab';

import type {HomeSearch} from './utils/home-search';
import type {HomeSectionKey} from './utils/section-layout';

declare module '@tanstack/react-router' {
  interface HistoryState {
    homeOpener?: string;
  }
}

export type HomeLink = Pick<LinkProps, 'to' | 'params' | 'search'>;

type OpenerLink = HomeLink & {
  'data-report-opener': string;
  onClick: (event: MouseEvent) => void;
};

export function useHomeLinks(part: HomeSectionKey) {
  const navigate = useNavigate({from: '/'});
  return (name: string, link: HomeLink): OpenerLink => {
    const opener = `${part}/${name}`;
    return {
      ...link,
      'data-report-opener': opener,
      onClick: (event: MouseEvent) => {
        if (opensNewTab(event)) return;
        event.preventDefault();
        void navigate({
          search: (previous) => previous,
          state: (previous) => ({...previous, homeOpener: opener}),
          replace: true,
          resetScroll: false,
        }).then(() => navigate(link));
      },
    };
  };
}

const scopeOf = ({period, accounts}: HomeSearch) => JSON.stringify([period, accounts]);

const partOf = (opener: string) =>
  opener.includes('/') ? opener.slice(0, opener.indexOf('/')) : 'spending';

export function useFocusOpener(root: RefObject<HTMLElement | null>, search: HomeSearch) {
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
      root.current?.querySelector<HTMLElement>(`[data-report-opener='${opener}']`) ??
      root.current?.querySelector<HTMLElement>(`[data-home-part='${partOf(opener)}'] [data-retry]`);
    if (!target) return;
    restored.current = key;
    target.focus({preventScroll: true});
  });
}
