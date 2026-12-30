import {
  type HistoryState,
  type LinkProps,
  type NavigateOptions,
  type RegisteredRouter,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import {type MouseEvent, useEffect, useRef} from 'react';

import {
  type DetailsTrail,
  type Search,
  detailsIn,
  nameOfDetails,
  ownDetails,
  withoutSlash,
} from '@/utils/details-address';
import {fromOwnList, withoutDetails} from '@/utils/details-trail';
import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';
import {bringIntoView, knowsScrollOf} from '@/utils/page-scroller';
import {shownPage} from '@/utils/shown-page';

import {isWide} from './use-is-wide';
import {type Kept, useKeepInEntry, useShownEntry, withoutOpener} from './use-shown-entry';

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

function targetOf(router: RegisteredRouter, {href, to, search}: NavigateOptions) {
  if (href) {
    const {pathname, search: written} = new URL(href, location.origin);
    return {path: pathname, search: router.options.parseSearch(written) as Search};
  }
  return typeof to === 'string' && typeof search === 'object'
    ? {path: to === '.' ? shownPage(router).pathname : to, search: search as Search}
    : undefined;
}

function openingDetails(router: RegisteredRouter, next: NavigateOptions): NavigateOptions {
  const target = targetOf(router, next);
  const details = target && detailsIn(target.path, target.search);
  if (!details) return next;
  const {pathname, search: shown, state} = shownPage(router);
  const over = {...withoutDetails(pathname, shown), ...target.search, open: undefined};
  const isShownHere =
    withoutSlash(target.path) === withoutSlash(pathname) &&
    ownDetails(pathname, over)?.kind === details.kind;
  if (isShownHere) {
    const isOpen = detailsIn(pathname, shown) !== undefined;
    const first = {kind: details.kind, search: target.search};
    return {
      ...next,
      replace: isOpen,
      search: over,
      state: {...(next.state as HistoryState), details: fromOwnList(state, isOpen, first)},
    } as NavigateOptions;
  }
  const trail: DetailsTrail = {
    start: {index: state.__TSR_index, isOwnPage: false},
    first: {kind: details.kind, search: target.search},
    below: [],
  };
  if (isWide()) return {...next, state: {details: trail}};
  return {
    to: pathname,
    search: {...shown, open: nameOfDetails(details)},
    state: {...withoutOpener(state), details: trail},
    resetScroll: false,
  } as NavigateOptions;
}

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
