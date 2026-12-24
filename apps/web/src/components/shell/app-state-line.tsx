import {type Query, type QueryCache, notifyManager, useQueryClient} from '@tanstack/react-query';
import {useCallback, useSyncExternalStore} from 'react';

import {StateLine} from '@/components/core/state-line';
import {failedAtLabel} from '@/components/shared/load-failure';
import {useIsOnline} from '@/hooks/use-connection';
import {useLocalDate} from '@/hooks/use-local-date';
import {HttpError} from '@/utils/api';
import {isSavedBankData} from '@/utils/offline-storage';

const isGone = (error: unknown) => error instanceof HttpError && error.status === 404;

const isRefreshFailed = ({state}: Query) =>
  state.status === 'error' && !state.fetchMeta?.fetchMore && !isGone(state.error);

const oldestShownUpdate = (cache: QueryCache, counts: (query: Query) => boolean) => {
  const shown = cache
    .getAll()
    .filter(
      (query) =>
        isSavedBankData(query) &&
        query.getObserversCount() > 0 &&
        query.state.data !== undefined &&
        counts(query),
    )
    .map((query) => query.state.dataUpdatedAt);
  return shown.length ? Math.min(...shown) : 0;
};

export function AppStateLine({className}: {className?: string}) {
  const isOnline = useIsOnline();
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(notifyManager.batchCalls(listener)),
    [cache],
  );
  const updatedAt = useSyncExternalStore(subscribe, () =>
    oldestShownUpdate(cache, isOnline ? isRefreshFailed : () => true),
  );
  useLocalDate();
  const time = updatedAt > 0 && failedAtLabel(updatedAt);
  return (
    <div role='status' className={className}>
      {!isOnline && (
        <StateLine
          look='offline'
          parts={[...(time ? [`updated ${time}`] : []), "Can't save changes"]}
        />
      )}
      {isOnline && time && <StateLine look='stale' parts={[`from ${time}`]} />}
    </div>
  );
}
