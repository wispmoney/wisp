// apps/web/docs/frontend-conventions.md, "Query caches": Spending's reads poll, as categorization and conversion
// finish unseen.
export const HOME_REFRESH_INTERVAL_MS = 30_000;

export const FRESHNESS = {
  refetchInterval: HOME_REFRESH_INTERVAL_MS,
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
} as const;
