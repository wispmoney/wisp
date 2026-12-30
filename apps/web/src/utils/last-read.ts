import type {QueryClient, QueryKey} from '@tanstack/react-query';

export const lastRead = <Data>(client: QueryClient, under: QueryKey) =>
  client
    .getQueriesData<Data>({queryKey: under})
    .map(([, data]) => data)
    .filter((data) => data !== undefined)
    .pop();
