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
      return navigate({
        ...options,
        to: page.pathname as NavigateOptions['to'],
        search: search(shown.search),
        state: typeof state === 'function' ? state(shown.state) : state,
      } as NavigateOptions);
    },
    [router, navigate],
  );
}
