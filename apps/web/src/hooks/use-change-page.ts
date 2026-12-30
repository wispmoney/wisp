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

import {type DetailsTrail, detailsIn} from '@/utils/details-address';
import {usedByPerson, withoutLeftDetails} from '@/utils/details-trail';
import {shownPage} from '@/utils/shown-page';

type Path = RouteIds<RegisteredRouter['routeTree']>;
type SearchOf<Page extends Path> = RouteById<
  RegisteredRouter['routeTree'],
  Page
>['types']['fullSearchSchema'];

type Change<Search> = {
  search: (shown: Search) => Search;
  state?: HistoryState | ((shown: HistoryState) => HistoryState);
  details?: DetailsTrail | 'kept';
  replace?: boolean;
  resetScroll?: boolean;
};

export function useChangePage<Page extends Path>() {
  const router = useRouter();
  const navigate = useNavigate();
  return useCallback(
    ({search, state, details, ...options}: Change<SearchOf<Page>>) => {
      const shown = shownPage(router);
      const next = withoutLeftDetails(shown.pathname, shown.search, search(shown.search));
      const given = typeof state === 'function' ? state(shown.state) : state;
      const trailOf = () => {
        if (details && details !== 'kept') return details;
        const trail = shown.state.details;
        if (!trail || !detailsIn(shown.pathname, next)) return undefined;
        return details ? trail : usedByPerson(trail, {isReplaced: options.replace ?? false});
      };
      return navigate({
        ...options,
        to: shown.pathname as NavigateOptions['to'],
        search: next,
        state: {...given, details: trailOf()},
      } as NavigateOptions);
    },
    [router, navigate],
  );
}
