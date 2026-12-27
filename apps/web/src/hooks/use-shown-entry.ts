import {type HistoryState, useNavigate, useRouteContext, useRouter} from '@tanstack/react-router';

export type Kept = {search?: Record<string, string | undefined>; state?: HistoryState};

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
  const router = useRouter();
  return async ({search, state}: Kept) => {
    if (isNextLoading()) return;
    const {maskedLocation} = router.latestLocation;
    await navigate({
      to: '.',
      mask: maskedLocation && {to: maskedLocation.href},
      search: (previous) => ({...previous, ...search}),
      state: (previous) => ({...withoutOpener(previous), ...state}),
      replace: true,
      resetScroll: false,
    });
  };
}
