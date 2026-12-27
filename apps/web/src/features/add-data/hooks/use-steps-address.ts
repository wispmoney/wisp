import {
  type AnyRouter,
  type ParsedLocation,
  useMatch,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import {type RefObject, useCallback, useLayoutEffect, useRef} from 'react';

import {addressKey} from '@/features/file-import/utils/step-address';
import type {Origin} from '@/utils/connecting-bank';

import {ADD_DATA_PATH, type AddDataSearch, givesWay} from '../utils/add-data-address';

declare module '@tanstack/react-router' {
  interface HistoryState {
    addData?: {from: Origin | null; before: string | null; turn: number};
  }
}

type Place = {
  key: string;
  step: AddDataSearch['step'];
  before: string | null;
  from: Origin | null;
  turn: number;
};

const MOST_TURNS_IN_ENTRY = 1000;

const positionOf = (entryIndex: number, turns: number) => entryIndex + turns / MOST_TURNS_IN_ENTRY;

const isAddData = ({pathname}: ParsedLocation) => pathname === ADD_DATA_PATH;

// TanStack Router: a location it finishes loading cancels a step back that has only just begun.
function whenLoaded(router: AnyRouter, act: () => void) {
  if (!router.state.isLoading) return act();
  const stop = router.subscribe('onResolved', () => {
    stop();
    act();
  });
}

export function useStepsAddress(isFirstRun: RefObject<boolean>) {
  const router = useRouter();
  const isShown = useMatch({from: ADD_DATA_PATH, shouldThrow: false}) !== undefined;
  const location = useRouterState({
    select: ({location, resolvedLocation}) =>
      [location, resolvedLocation].find((one) => one !== undefined && isAddData(one)),
  });
  const shown = isShown ? location : undefined;
  const search = shown?.search;
  const placeRef = useRef<Place | null>(null);
  const expectedRef = useRef<string | null>(null);
  const leavingRef = useRef(false);

  const go = useCallback(
    (
      to: AddDataSearch,
      {
        replace,
        returns = false,
        staysPut = false,
        from,
      }: {replace?: boolean; returns?: boolean; staysPut?: boolean; from?: Origin | null} = {},
    ) => {
      const place = placeRef.current;
      const key = addressKey(to);
      const entry = router.state.location;
      if (place && place.key === key) return;
      expectedRef.current = key;
      leavingRef.current = false;
      if (place && place.before === key && !replace) {
        placeRef.current = {...place, key, step: to.step, before: null};
        return whenLoaded(router, () => router.history.back());
      }
      const replaces = replace ?? (place !== null && givesWay(place.step));
      const ends = to.step === 'importing';
      const under = replaces ? (place?.before ?? null) : (place?.key ?? null);
      const next = {
        key,
        step: to.step,
        before: ends ? null : under,
        turn: replaces ? (place?.turn ?? 0) + (returns ? -1 : 1) : 0,
        from:
          place?.from ??
          (from === undefined && !place
            ? {
                index: entry.state.__TSR_index,
                href: entry.href,
                firstRun: isFirstRun.current,
              }
            : (from ?? null)),
      };
      placeRef.current = next;
      void router
        .navigate({
          to: ADD_DATA_PATH,
          search: to,
          state: (previous) => ({
            ...previous,
            addData: {from: next.from, before: next.before, turn: next.turn},
          }),
          replace: replaces,
          resetScroll: !staysPut,
        })
        .finally(() => {
          if (expectedRef.current === key) expectedRef.current = null;
          if (!isAddData(router.state.location)) placeRef.current = null;
        });
    },
    [isFirstRun, router],
  );

  const close = useCallback(() => {
    if (!placeRef.current || leavingRef.current) return;
    leavingRef.current = true;
    const {from} = placeRef.current;
    const {__TSR_index: index} = router.history.location.state;
    if (from && from.index !== null && from.index < index)
      return router.history.go(from.index - index);
    void router.navigate({href: from?.href ?? '/', replace: true});
  }, [router]);

  const {before = null, from = null, turn = 0} = shown?.state.addData ?? {};
  const startedAsFirstRun = useCallback(() => {
    const place = placeRef.current;
    return place ? (place.from?.firstRun ?? false) : isFirstRun.current;
  }, [isFirstRun]);
  const moves = {shown, search, placeRef, expectedRef, leavingRef};
  const position = positionOf(shown?.state.__TSR_index ?? 0, turn);
  return {search, position, before, from, go, close, startedAsFirstRun, moves};
}

export function useFollowedAddress(
  {shown, search, placeRef, expectedRef, leavingRef}: ReturnType<typeof useStepsAddress>['moves'],
  {onTraversed, onLeft}: {onTraversed: (search: AddDataSearch) => void; onLeft: () => void},
) {
  const latest = useRef({onTraversed, onLeft});
  useLayoutEffect(() => {
    latest.current = {onTraversed, onLeft};
  });
  useLayoutEffect(() => {
    if (!shown || !search) {
      leavingRef.current = false;
      if (placeRef.current && expectedRef.current === null) {
        placeRef.current = null;
        latest.current.onLeft();
      }
      return;
    }
    const key = addressKey(search);
    if (expectedRef.current !== null && expectedRef.current !== key) return;
    const isOwn = expectedRef.current === key;
    expectedRef.current = null;
    placeRef.current = {
      key,
      step: search.step,
      before: shown.state.addData?.before ?? null,
      from: shown.state.addData?.from ?? null,
      turn: shown.state.addData?.turn ?? 0,
    };
    if (!isOwn) latest.current.onTraversed(search);
  }, [shown, search, placeRef, expectedRef, leavingRef]);
}
