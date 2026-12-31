import {type HistoryState, useNavigate, useRouteContext, useRouter} from '@tanstack/react-router';

import {usedByPerson} from '@/utils/details-trail';

export interface LeftDetails {
  pressed?: {selector: string; top: number; scrollTop: number};
  folds: readonly string[];
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    leftDetails?: LeftDetails;
  }
}

export type Kept = {
  search?: Record<string, string | undefined>;
  state?: HistoryState;
  usesPage?: boolean;
};

export const withoutOpener = <State extends HistoryState>(state: State): State => ({
  ...state,
  opener: undefined,
});

export const useShownEntry = () => useRouteContext({from: '__root__', select: ({entry}) => entry});

export function useIsNextLoading() {
  const router = useRouter();
  const shown = useShownEntry();
  return () => router.latestLocation.state.__TSR_index !== shown.__TSR_index;
}

export function useKeepInEntry() {
  const navigate = useNavigate();
  const isNextLoading = useIsNextLoading();
  return async ({search, state, usesPage}: Kept) => {
    if (isNextLoading()) return;
    await navigate({
      to: '.',
      search: (previous) => ({...previous, ...search}),
      state: ({details, ...previous}) => ({
        ...withoutOpener(previous),
        details: details && usesPage ? usedByPerson(details, {isReplaced: true}) : details,
        ...state,
      }),
      replace: true,
      resetScroll: false,
    });
  };
}
