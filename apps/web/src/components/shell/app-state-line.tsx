import {type QueryCache, notifyManager, useQueryClient} from '@tanstack/react-query';
import {useCallback, useSyncExternalStore} from 'react';

import {StateLine} from '@/components/core/state-line';
import {momentLabel} from '@/components/shared/load-failure';
import {isBankData} from '@/features/banking/api/invalidate-bank-derived-data';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';
import {lastRefreshOf} from '@/utils/last-refresh';
import {isSavedBankData} from '@/utils/offline-storage';

const oldest = (times: number[]) => (times.length ? Math.min(...times) : 0);

const shownWithFigures = (cache: QueryCache) =>
  cache.getAll().filter((query) => query.getObserversCount() > 0 && query.state.data !== undefined);

const oldestSaved = (cache: QueryCache) =>
  oldest(
    shownWithFigures(cache)
      .filter(isSavedBankData)
      .map((query) => query.state.dataUpdatedAt),
  );

const oldestNotRefreshed = (cache: QueryCache) =>
  oldest(
    shownWithFigures(cache)
      .filter(isBankData)
      .map(lastRefreshOf)
      .filter(({hasFailed}) => hasFailed)
      .map(({readAt}) => readAt),
  );

export function AppStateLine({place, className}: {place: 'bar' | 'strip'; className?: string}) {
  const isOnline = useIsOnline();
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(notifyManager.batchCalls(listener)),
    [cache],
  );
  const updatedAt = useSyncExternalStore(subscribe, () =>
    isOnline ? oldestNotRefreshed(cache) : oldestSaved(cache),
  );
  useLocalDate();
  const time = updatedAt > 0 && momentLabel(updatedAt);
  return (
    <div role='status' className={className}>
      {!isOnline && (
        <StateLine
          look='offline'
          place={place}
          parts={[...(time ? [`updated ${time}`] : []), "Can't save changes"]}
        />
      )}
      {isOnline && time && <StateLine look='stale' place={place} parts={[`from ${time}`]} />}
    </div>
  );
}
