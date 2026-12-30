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

import {detailsIn} from '@/utils/details-address';
import {usedByPerson} from '@/utils/details-trail';
import {shownPage} from '@/utils/shown-page';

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

export function useChangePage<Page extends Path>() {
  const router = useRouter();
  const navigate = useNavigate();
  return useCallback(
    ({search, state, ...options}: Change<SearchOf<Page>>) => {
      const shown = shownPage(router);
      const next = search(shown.search);
      const given = typeof state === 'function' ? state(shown.state) : state;
      const {details} = shown.state;
      const keepsDetails = details && !given?.details && detailsIn(shown.pathname, next);
      return navigate({
        ...options,
        to: shown.pathname as NavigateOptions['to'],
        search: next,
        state: keepsDetails ? {...given, details: usedByPerson(details)} : given,
      } as NavigateOptions);
    },
    [router, navigate],
  );
}
