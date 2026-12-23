import {type QueryCache, notifyManager, useQueryClient} from '@tanstack/react-query';
import {format, isToday} from 'date-fns';
import {CloudOff} from 'lucide-react';
import {useCallback, useSyncExternalStore} from 'react';

import {useIsOnline} from '@/hooks/use-connection';
import {isSavedBankData} from '@/utils/offline-storage';

const oldestShownUpdate = (cache: QueryCache) => {
  const shown = cache
    .getAll()
    .filter(
      (query) =>
        isSavedBankData(query) && query.getObserversCount() > 0 && query.state.data !== undefined,
    )
    .map((query) => query.state.dataUpdatedAt);
  return shown.length ? Math.min(...shown) : 0;
};

export function OfflineStatus() {
  const isOnline = useIsOnline();
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(notifyManager.batchCalls(listener)),
    [cache],
  );
  const updatedAt = useSyncExternalStore(subscribe, () =>
    isOnline ? 0 : oldestShownUpdate(cache),
  );
  if (isOnline) return null;

  return (
    <p
      role='status'
      title="Can't reach Wisp. Changes can't be saved until the connection returns."
      className='ml-auto flex items-center gap-1.5 text-body-small text-muted-foreground'
    >
      <CloudOff className='size-3.5 shrink-0' aria-hidden />
      <span>
        Offline
        {updatedAt > 0 && (
          <>
            {' · '}
            updated {format(updatedAt, isToday(updatedAt) ? 'HH:mm' : 'd MMM, HH:mm')}
          </>
        )}
      </span>
    </p>
  );
}
