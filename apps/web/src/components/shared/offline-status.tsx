import {useQueryClient} from '@tanstack/react-query';
import {format, isToday} from 'date-fns';
import {CloudOff} from 'lucide-react';

import {useIsOnline} from '@/hooks/use-connection';

/** Says that Wisp is unreachable and how recent the data on screen is. */
export function OfflineStatus() {
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  if (isOnline) return null;

  // Nothing is refreshed while offline, so the newest saved data is when Wisp last answered.
  const updatedAt = Math.max(
    0,
    ...queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state.dataUpdatedAt),
  );

  return (
    <p
      role='status'
      title="Wisp is unreachable. It can't save changes until the connection returns."
      className='ml-auto flex shrink-0 items-center gap-1.5 text-body-small whitespace-nowrap text-muted-foreground'
    >
      <CloudOff className='size-3.5' aria-hidden />
      {/* Beside a phone sub-page's centred title the label drops its time, and below 375px shows as the icon alone,
          so the page's own controls keep their room; the tooltip still says the rest. */}
      <span className='group-has-data-sub-page-bar/header:max-[374px]:sr-only'>
        Offline
        {updatedAt > 0 && (
          <span className='group-has-data-sub-page-bar/header:sr-only'>
            {' · '}
            <span className='max-sm:hidden'>updated </span>
            {format(updatedAt, isToday(updatedAt) ? 'HH:mm' : 'MMM d, HH:mm')}
          </span>
        )}
      </span>
    </p>
  );
}
