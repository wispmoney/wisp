import {
  type HistoryState,
  type NavigateOptions,
  type RegisteredRouter,
  deepEqual,
  useRouter,
} from '@tanstack/react-router';
import {useCallback} from 'react';

import {
  type Details,
  type DetailsTrail,
  type Search,
  detailsIn,
  nameOfDetails,
  ownDetails,
  withoutSlash,
} from '@/utils/details-address';
import {fromOwnList, renamed, withoutDetails} from '@/utils/details-trail';
import {holdPageScroll, holdScrollOf} from '@/utils/page-scroller';
import {shownPage} from '@/utils/shown-page';

import {keptGrownList} from './use-grown-list';
import {useHistoryStepBack} from './use-history-step-back';
import {isWide} from './use-is-wide';
import {type LeftDetails, useKeepInEntry, withoutOpener} from './use-shown-entry';

function targetOf(router: RegisteredRouter, {href, to, search}: NavigateOptions) {
  if (href) {
    const {pathname, search: written} = new URL(href, location.origin);
    return {path: pathname, search: router.options.parseSearch(written) as Search};
  }
  return typeof to === 'string' && typeof search === 'object'
    ? {path: to === '.' ? shownPage(router).pathname : to, search: search as Search}
    : undefined;
}

export function openingDetails(router: RegisteredRouter, next: NavigateOptions): NavigateOptions {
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

function carryPageBack(router: RegisteredRouter) {
  const {pathname, search, state} = shownPage(router);
  const left = {search: withoutDetails(pathname, search), ...keptGrownList(state)};
  const stop = router.history.subscribe(() => {
    stop();
    const start = router.parseLocation(router.history.location);
    const found = {
      search: withoutDetails(pathname, start.search),
      ...keptGrownList(start.state),
    };
    if (deepEqual(left, found)) return;
    holdScrollOf(start);
    void router.navigate({
      to: start.pathname,
      search: left.search,
      state: {...start.state, grownLists: left.grownLists},
      replace: true,
      resetScroll: false,
    } as NavigateOptions);
  });
}

export function useDetailsSteps() {
  const router = useRouter();
  const keep = useKeepInEntry();
  const {isSteppingBack, stepBackBefore} = useHistoryStepBack();

  const back = useCallback(() => {
    if (isSteppingBack()) return;
    const {pathname, search, state} = router.latestLocation;
    const {details} = state;
    if (!details || details.below.length > (details.linked ?? 0)) return router.history.back();
    const below = details.below.slice(0, -1);
    const open = below.length > 0 ? details.below[below.length] : undefined;
    void router.navigate({
      to: pathname,
      search: {...search, open},
      state: {...withoutOpener(state), details: {...details, below, linked: below.length}},
      replace: true,
      resetScroll: false,
    } as NavigateOptions);
  }, [router, isSteppingBack]);

  const rename = useCallback(
    (target: Details) => {
      const {pathname, search, state} = router.latestLocation;
      const next = renamed(pathname, search, state.details, target);
      if (!next) return;
      void router.navigate({
        to: pathname,
        search: next.search,
        state: {...state, details: next.details},
        replace: true,
        resetScroll: false,
      } as NavigateOptions);
    },
    [router],
  );

  const openFurther = useCallback(
    (target: Details, left: LeftDetails) => {
      const {pathname, search, state} = router.latestLocation;
      const shown = detailsIn(pathname, search);
      if (!shown || nameOfDetails(shown) === nameOfDetails(target)) return;
      const trail: DetailsTrail = state.details ?? {
        first: {kind: shown.kind, search},
        below: [],
      };
      if (trail.below[trail.below.length - 1] === nameOfDetails(target)) return back();
      void keep({state: {leftDetails: left}}).then(() =>
        router.navigate({
          to: '.',
          search: (previous: Search) => ({...previous, open: nameOfDetails(target)}),
          state: (previous: HistoryState) => ({
            ...withoutOpener(previous),
            leftDetails: undefined,
            details: {
              ...trail,
              session: undefined,
              below: [...trail.below, nameOfDetails(shown)],
            },
          }),
          resetScroll: false,
        } as NavigateOptions),
      );
    },
    [router, keep, back],
  );

  const close = useCallback(
    (onClosed?: () => void, {staysOnPage = false} = {}) => {
      if (isSteppingBack()) return;
      const {state} = router.latestLocation;
      const {start: from, below = [], linked = 0} = state.details ?? {};
      const start = staysOnPage && !from?.isOwnPage ? undefined : from;
      const steps = below.length - linked;
      const leaveOut = () => {
        const {pathname, search} = router.latestLocation;
        void router
          .navigate({
            to: '.',
            search: withoutDetails(pathname, search),
            state: (previous: HistoryState) => ({
              ...withoutOpener(previous),
              details: undefined,
              leftDetails: undefined,
            }),
            replace: true,
            resetScroll: false,
          } as NavigateOptions)
          .then(onClosed);
      };
      if (!start && steps === 0) return leaveOut();
      holdPageScroll();
      if (start?.isOwnPage) carryPageBack(router);
      if (start) return stepBackBefore(start.index + 1, onClosed);
      stepBackBefore(state.__TSR_index - steps + 1, () => {
        holdPageScroll();
        leaveOut();
      });
    },
    [router, isSteppingBack, stepBackBefore],
  );

  return {openFurther, close, back, rename};
}
