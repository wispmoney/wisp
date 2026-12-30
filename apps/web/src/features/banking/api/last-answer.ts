import type {QueryClient, QueryKey} from '@tanstack/react-query';

export const lastAnswer = <T>(
  queryClient: QueryClient,
  root: QueryKey,
  isWanted: (key: QueryKey) => boolean = () => true,
) =>
  queryClient
    .getQueryCache()
    .findAll({queryKey: root})
    .filter(({queryKey, state}) => state.data !== undefined && isWanted(queryKey))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0]?.state.data as T | undefined;
