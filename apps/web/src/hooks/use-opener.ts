import {type LinkProps, type NavigateOptions, useNavigate, useRouter} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useRef} from 'react';

import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';
import {bringIntoView, knowsScrollOf} from '@/utils/page-scroller';

import {openingDetails} from './use-details';
import {type Kept, useKeepInEntry, useShownEntry} from './use-shown-entry';

export type Opener = {part: string; name: string};

declare module '@tanstack/react-router' {
  interface HistoryState {
    opener?: Opener;
  }
}

export type PageLink = Pick<LinkProps, 'to' | 'params' | 'search' | 'state'>;

export type OpenerLink = PageLink & {
  'data-report-opener': string;
  onClick: (event: MouseEvent) => void;
};

export function useLeavePage() {
  const navigate = useNavigate();
  const router = useRouter();
  const keep = useKeepInEntry();
  return (opener: Opener, next: NavigateOptions, kept?: Kept) =>
    void keep({...kept, state: {...kept?.state, opener}}).then(() =>
      navigate(openingDetails(router, next)),
    );
}

export function useOpenerLinks(part: string) {
  const leave = useLeavePage();
  return (name: string, link: PageLink): OpenerLink => ({
    ...link,
    'data-report-opener': name,
    onClick: (event) => {
      if (opensNewTab(event)) return;
      event.preventDefault();
      leave({part, name}, link);
    },
  });
}

export function useOpenersIn(part: string) {
  const leave = useLeavePage();
  return {
    'data-opener-part': part,
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      const link = (event.target as Element).closest('a');
      const href = link?.getAttribute('href');
      if (!href?.startsWith('/') || !event.currentTarget.contains(link)) return;
      if (link?.dataset.reportOpener || opensNewTab(event)) return;
      event.preventDefault();
      leave({part, name: href}, {href});
    },
  };
}

const shownIn = (part: string, selector: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-opener-part='${part}'] ${selector}, [data-opener-part='${part}']${selector}`,
    ),
  ].find(isShown);

export const openerElement = ({part, name}: Opener) =>
  shownIn(part, `[data-report-opener='${CSS.escape(name)}']`);

export function useFocusOpener() {
  const {__TSR_key: key, opener} = useShownEntry();
  const isRestored = useRef(false);
  useEffect(() => {
    isRestored.current = false;
    const movedOn = () => (isRestored.current = true);
    document.addEventListener('focusin', movedOn);
    return () => document.removeEventListener('focusin', movedOn);
  }, [key]);
  useEffect(() => {
    if (!opener || isRestored.current) return;
    const target =
      openerElement(opener) ??
      shownIn(opener.part, `[href='${CSS.escape(opener.name)}']`) ??
      shownIn(opener.part, '[data-retry]');
    if (!target) return;
    isRestored.current = true;
    target.focus({preventScroll: true});
    if (!knowsScrollOf(key)) bringIntoView(target);
  });
}
