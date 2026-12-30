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
} from '@/utils/details-address';
import {renamed, withoutDetails} from '@/utils/details-trail';
import {guardsNextPress} from '@/utils/double-press';
import {holdPageScroll, holdScrollOf} from '@/utils/page-scroller';
import {shownPage} from '@/utils/shown-page';

import {keptGrownList} from './use-grown-list';
import {useHistoryStepBack} from './use-history-step-back';
import {type LeftDetails, useKeepInEntry, withoutOpener} from './use-shown-entry';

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
    guardsNextPress();
    const {pathname, search, state} = router.latestLocation;
    const {details} = state;
    if (!details || details.below.length > (details.linked ?? 0))
      return stepBackBefore(state.__TSR_index);
    const below = details.below.slice(0, -1);
    const under = details.below[below.length];
    const own = ownDetails(pathname, search);
    const open = own && nameOfDetails(own) === under ? undefined : under;
    void router.navigate({
      to: pathname,
      search: {...search, open},
      state: {...withoutOpener(state), details: {...details, below, linked: below.length}},
      replace: true,
      resetScroll: false,
    } as NavigateOptions);
  }, [router, isSteppingBack, stepBackBefore]);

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
