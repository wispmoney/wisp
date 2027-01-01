import {type QueryCache, notifyManager, useQueryClient} from '@tanstack/react-query';
import {useCallback, useSyncExternalStore} from 'react';

import {StateLine} from '@/components/core/state-line';
import {isBankData} from '@/features/banking/api/invalidate-bank-derived-data';
import {isSavedBankData} from '@/features/banking/api/saved-bank-data';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';
import {momentLabel} from '@/utils/day-labels';
import {lastRefreshOf} from '@/utils/last-refresh';

const shownWithFigures = (cache: QueryCache) =>
  cache.getAll().filter((query) => query.getObserversCount() > 0 && query.state.data !== undefined);

const readsBehind = (cache: QueryCache, isOnline: boolean) =>
  isOnline
    ? shownWithFigures(cache)
        .filter(isBankData)
        .map(lastRefreshOf)
        .filter(({hasFailed}) => hasFailed)
    : shownWithFigures(cache).filter(isSavedBankData).map(lastRefreshOf);

const oldestRead = (cache: QueryCache, isOnline: boolean) => {
  const times = readsBehind(cache, isOnline).map(({readAt}) => readAt);
  return times.length ? Math.min(...times) : 0;
};

export function AppStateLine({place, className}: {place: 'bar' | 'strip'; className?: string}) {
  const isOnline = useIsOnline();
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(notifyManager.batchCalls(listener)),
    [cache],
  );
  const updatedAt = useSyncExternalStore(subscribe, () => oldestRead(cache, isOnline));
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
