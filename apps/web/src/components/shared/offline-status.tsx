import {type QueryCache, useQueryClient} from '@tanstack/react-query';
import {format, isToday} from 'date-fns';
import {CloudOff} from 'lucide-react';
import {useCallback, useSyncExternalStore} from 'react';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {useIsOnline} from '@/hooks/use-connection';

const pageDataRoots = new Set<unknown>([
  bankQueryKeys.connections[0],
  bankQueryKeys.reportingCurrency[0],
  bankQueryKeys.transactionsRoot[0],
  bankQueryKeys.transactionRoot[0],
  dashboardQueryKeys.root[0],
]);

const oldestShownUpdate = (cache: QueryCache) => {
  const shown = cache
    .getAll()
    .filter(
      (query) =>
        pageDataRoots.has(query.queryKey[0]) &&
        query.getObserversCount() > 0 &&
        query.state.data !== undefined,
    )
    .map((query) => query.state.dataUpdatedAt);
  return shown.length ? Math.min(...shown) : 0;
};

export function OfflineStatus() {
  const isOnline = useIsOnline();
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((listener: () => void) => cache.subscribe(listener), [cache]);
  const updatedAt = useSyncExternalStore(subscribe, () =>
    isOnline ? 0 : oldestShownUpdate(cache),
  );
  if (isOnline) return null;

  return (
    <p
      role='status'
      title="Wisp is unreachable. It can't save changes until the connection returns."
      className='ml-auto flex shrink-0 items-center gap-1.5 text-body-small whitespace-nowrap text-muted-foreground'
    >
      <CloudOff className='size-3.5' aria-hidden />
      <span className='group-has-data-offline-icon/header:sr-only group-has-data-sub-page-bar/header:max-[374px]:sr-only group-has-data-wraps/header:max-[374px]:sr-only'>
        Offline
        {updatedAt > 0 && (
          <span className='max-md:sr-only'>
            {' · '}
            updated {format(updatedAt, isToday(updatedAt) ? 'HH:mm' : 'd MMM, HH:mm')}
          </span>
        )}
      </span>
    </p>
  );
}
