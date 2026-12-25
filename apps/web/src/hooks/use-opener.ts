import {
  type LinkProps,
  type NavigateOptions,
  useLocation,
  useNavigate,
} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useRef} from 'react';

import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';

type Opener = {part: string; name: string};

declare module '@tanstack/react-router' {
  interface HistoryState {
    opener?: Opener;
  }
}

export type PageLink = Pick<LinkProps, 'to' | 'params' | 'search'>;

export type OpenerLink = PageLink & {
  'data-report-opener': string;
  onClick: (event: MouseEvent) => void;
};

export function useLeavePage() {
  const navigate = useNavigate();
  return (opener: Opener, next: NavigateOptions, day?: string) =>
    void navigate({
      to: '.',
      search: (previous) => (day ? {...previous, day} : previous),
      state: (previous) => ({...previous, opener}),
      replace: true,
      resetScroll: false,
    }).then(() => navigate(next));
}

export function useOpenerLinks(part: string) {
  const leave = useLeavePage();
  return (name: string, link: PageLink, day?: string): OpenerLink => ({
    ...link,
    'data-report-opener': name,
    onClick: (event) => {
      if (opensNewTab(event)) return;
      event.preventDefault();
      leave({part, name}, link, day);
    },
  });
}

const shownIn = (part: string, selector: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-opener-part='${part}'] ${selector}, [data-opener-part='${part}']${selector}`,
    ),
  ].find(isShown);

export function useFocusOpener<Search extends object>(
  search: Search,
  scopeOf: (search: Partial<Search>) => unknown,
) {
  const {key, opener, entry} = useLocation({
    select: (location) => ({
      key: location.state.__TSR_key,
      opener: location.state.opener,
      entry: JSON.stringify(scopeOf(location.search as Partial<Search>)),
    }),
  });
  const shows = JSON.stringify(scopeOf(search));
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
