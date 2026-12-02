import {ArrowLeft, FileQuestion, X} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {HttpError} from '@/utils/api';

import {useGetMerchant} from '../api/use-get-merchant';
import {MerchantDetail} from './merchant-detail';

export function MerchantPanel({
  id,
  onBack,
  backLabel = 'All merchants',
  onClose,
}: {
  id: string;
  onBack?: () => void;
  backLabel?: string;
  onClose: () => void;
}) {
  const {merchant, isPending, isError, error, refetch} = useGetMerchant(id);
  const accepted = useFiguresCurrencyAccepted();
  // A panel opened from another view goes back to it from every state, not only once the merchant has loaded.
  const back = onBack && (
    <Button
      variant='ghost'
      size='sm'
      onClick={onBack}
      className='-ml-2.5 text-muted-foreground max-sm:h-11'
    >
      <ArrowLeft aria-hidden />
      {backLabel}
    </Button>
  );
  const leave = back ?? (
    <Button variant='outline' size='sm' onClick={onClose}>
      Close
    </Button>
  );
  if (isPending || (merchant && !accepted(merchant.baseCurrency)))
    return (
      // Close stays where the loaded merchant puts it, so the panel can be left before it loads.
      <div className='grid gap-3'>
        <div className='flex items-start justify-between'>
          {back ?? <span />}
          <Button
            variant='ghost'
            size='icon'
            onClick={onClose}
            aria-label='Close merchant'
            className='-mt-1 -mr-2 max-sm:size-11'
          >
            <X aria-hidden />
          </Button>
        </div>
        <Skeleton className='h-96' role='img' aria-label='Loading merchant' />
      </div>
    );
  if (error instanceof HttpError && error.status === 404)
    return (
      <StateMessage
        size='section'
        icon={FileQuestion}
        title='Merchant not found'
        description='There are no transactions with this merchant, or its name changed.'
      >
        {leave}
      </StateMessage>
    );
  if (isError || !merchant)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load this merchant"
        error={error}
        onRetry={refetch}
      >
        {back ?? (
          <Button variant='ghost' size='sm' onClick={onClose}>
            Close
          </Button>
        )}
      </LoadErrorState>
    );
  return (
    <MerchantDetail
      key={merchant.id}
      merchant={merchant}
      onBack={onBack}
      backLabel={backLabel}
      onClose={onClose}
    />
  );
}
