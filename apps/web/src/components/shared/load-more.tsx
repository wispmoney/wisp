import {type ComponentProps, useEffect} from 'react';
import {toast} from 'sonner';

import {rateLimitDescription} from '@/components/shared/load-failure';
import {Button} from '@/components/ui/button';
import {wasToasted} from '@/utils/api';

type NextPage = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  error?: Error | null;
  fetchNextPage: () => Promise<unknown>;
};

/**
 * The next page of a paged list, under its rows: "Load more" while there is one. A later page that fails keeps
 * the rows already loaded and says so in a toast with Try again; the button stays, so it can be tried again there too.
 */
export function LoadMore({query, label = 'Load more'}: {query: NextPage; label?: string}) {
  // Only these are read, so the list re-renders only when one of them changes.
  const {hasNextPage, isFetchingNextPage, isFetchNextPageError, error, fetchNextPage} = query;

  useEffect(() => {
    // Offline, expired sessions and the like are toasted by the api wrapper already.
    if (!isFetchNextPageError || (error && wasToasted(error))) return;
    toast.error("Couldn't load more.", {
      description: rateLimitDescription(error),
      id: 'load-more-failed',
      action: {label: 'Try again', onClick: () => void fetchNextPage()},
    });
  }, [error, fetchNextPage, isFetchNextPageError]);

  if (!hasNextPage) return null;
  return (
    <ListFooterButton
      disabled={isFetchingNextPage}
      aria-busy={isFetchingNextPage || undefined}
      onClick={() => void fetchNextPage()}
    >
      {label}
    </ListFooterButton>
  );
}

/** The full-width button under a list that shows more of it. */
export function ListFooterButton(
  props: Omit<ComponentProps<typeof Button>, 'className' | 'variant'>,
) {
  return <Button variant='ghost' className='w-full text-muted-foreground max-sm:h-11' {...props} />;
}
