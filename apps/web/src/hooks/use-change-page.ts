import {
  type HistoryState,
  type NavigateOptions,
  type RegisteredRouter,
  type RouteById,
  type RouteIds,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import {useCallback} from 'react';

import {detailsIn, usedByPerson} from '@/utils/details-address';

type Path = RouteIds<RegisteredRouter['routeTree']>;
type SearchOf<Page extends Path> = RouteById<
  RegisteredRouter['routeTree'],
  Page
>['types']['fullSearchSchema'];

type Change<Search> = {
  search: (shown: Search) => Search;
  state?: HistoryState | ((shown: HistoryState) => HistoryState);
  replace?: boolean;
  resetScroll?: boolean;
};

const withoutEnd = (path: string) => path.replace(/\/$/, '');

export function useChangePage<Page extends Path>() {
  const router = useRouter();
  const navigate = useNavigate();
  return useCallback(
    ({search, state, ...options}: Change<SearchOf<Page>>) => {
      const {matches} = router.state;
      const page = matches[matches.length - 1]!;
      const {latestLocation: latest} = router;
      const isOtherLoading = withoutEnd(latest.pathname) !== withoutEnd(page.pathname);
      const shown = isOtherLoading
        ? {search: page.search, state: matches[0]!.context.entry}
        : latest;
      const next = search(shown.search);
      const given = typeof state === 'function' ? state(shown.state) : state;
      const {details} = shown.state;
      const keepsDetails = details && !given?.details && detailsIn(page.pathname, next);
      return navigate({
        ...options,
        to: page.pathname as NavigateOptions['to'],
        search: next,
        state: keepsDetails ? {...given, details: usedByPerson(details)} : given,
      } as NavigateOptions);
    },
    [router, navigate],
  );
}
