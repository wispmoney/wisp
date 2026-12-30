import {
  type HistoryState,
  type NavigateOptions,
  type RegisteredRouter,
  useRouter,
} from '@tanstack/react-router';
import {useCallback} from 'react';

import {
  type Details,
  type DetailsTrail,
  detailsIn,
  nameOfDetails,
  withoutDetails,
} from '@/utils/details-address';
import {holdPageScroll} from '@/utils/page-scroller';

import {useHistoryStepBack} from './use-history-step-back';
import {isWide} from './use-is-wide';
import {type LeftDetails, useKeepInEntry, withoutOpener} from './use-shown-entry';

type Search = Record<string, unknown>;

const OTHER_PANELS = ['merchant', 'accountId'];

function targetOf(router: RegisteredRouter, {href, to, search}: NavigateOptions) {
  if (href) {
    const {pathname, search: written} = new URL(href, location.origin);
    return {path: pathname, search: router.options.parseSearch(written) as Search};
  }
  return typeof to === 'string' && typeof search === 'object'
    ? {path: to, search: search as Search}
    : undefined;
}

export function openingDetails(router: RegisteredRouter, next: NavigateOptions): NavigateOptions {
  const target = targetOf(router, next);
  const details = target && detailsIn(target.path, target.search);
  if (!details) return next;
  const {search: shown, state} = router.latestLocation;
  const trail: DetailsTrail = {
    start: {index: state.__TSR_index, isOwnPage: false},
    first: {kind: details.kind, search: target.search},
    below: [],
  };
  if (isWide() || OTHER_PANELS.some((panel) => panel in shown))
    return {...next, state: {details: trail}};
  return {
    to: '.',
    search: (previous: Search) => ({...previous, open: nameOfDetails(details)}),
    state: (previous: HistoryState) => ({...withoutOpener(previous), details: trail}),
    resetScroll: false,
  } as NavigateOptions;
}

export function useDetailsSteps() {
  const router = useRouter();
  const keep = useKeepInEntry();
  const {isSteppingBack, stepBackBefore} = useHistoryStepBack();

  const openFurther = useCallback(
    (target: Details, left: LeftDetails) => {
      const {pathname, search, state} = router.latestLocation;
      const shown = detailsIn(pathname, search);
      if (!shown || nameOfDetails(shown) === nameOfDetails(target)) return;
      const trail: DetailsTrail = state.details ?? {
        first: {kind: shown.kind, search},
        below: [],
      };
      if (trail.below[trail.below.length - 1] === nameOfDetails(target))
        return router.history.back();
      void keep({state: {leftDetails: left}}).then(() =>
        router.navigate({
          to: '.',
          search: (previous: Search) => ({...previous, open: nameOfDetails(target)}),
          state: (previous: HistoryState) => ({
            ...withoutOpener(previous),
            leftDetails: undefined,
            details: {...trail, below: [...trail.below, nameOfDetails(shown)]},
          }),
          resetScroll: false,
        } as NavigateOptions),
      );
    },
    [router, keep],
  );

  const close = useCallback(
    (onClosed?: () => void) => {
      if (isSteppingBack()) return;
      const {state} = router.latestLocation;
      const {start, below = []} = state.details ?? {};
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
      if (!start && below.length === 0) return leaveOut();
      holdPageScroll();
      if (start) return stepBackBefore(start.index + 1, onClosed);
      stepBackBefore(state.__TSR_index - below.length + 1, () => {
        holdPageScroll();
        leaveOut();
      });
    },
    [router, isSteppingBack, stepBackBefore],
  );

  const back = useCallback(() => {
    if (!isSteppingBack()) router.history.back();
  }, [router, isSteppingBack]);

  return {openFurther, close, back};
}
