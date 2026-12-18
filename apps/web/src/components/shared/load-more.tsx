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

export function LoadMore({query}: {query: NextPage}) {
  const {hasNextPage, isFetchingNextPage, isFetchNextPageError, error, fetchNextPage} = query;

  useEffect(() => {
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
      Load more
    </ListFooterButton>
  );
}

export function ListFooterButton(
  props: Omit<ComponentProps<typeof Button>, 'className' | 'variant'>,
) {
  return <Button variant='ghost' className='w-full text-muted-foreground max-sm:h-11' {...props} />;
}
