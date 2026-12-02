import {ArrowLeft, FileQuestion, X} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {TextBone, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {HttpError} from '@/utils/api';

import {useGetMerchant} from '../api/use-get-merchant';
import {MerchantDetail} from './merchant-detail';

export function MerchantPanel({
  id,
  onBack,
  backLabel = 'All merchants',
  keepListView,
  onClose,
}: {
  id: string;
  onBack?: () => void;
  backLabel?: string;
  keepListView?: boolean;
  onClose: () => void;
}) {
  const {merchant, isPending, isError, error, refetch} = useGetMerchant(id);
  const accepted = useFiguresCurrencyAccepted();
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
  const close = (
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
        <div role='img' aria-label='Loading merchant' className='grid grid-cols-1 gap-6'>
          <div className='flex items-center gap-3'>
            <Skeleton className='size-12 shrink-0 rounded-lg' />
            <Skeleton className='h-6 w-1/2' />
          </div>
          <div className='grid gap-5'>
            <Skeleton className='h-12 w-2/5' />
            <div className='@container'>
              <div className='grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border @xs:grid-cols-2 @lg:grid-cols-4'>
                {['Payments', 'Average payment', 'Since', 'How often'].map((label) => (
                  <div key={label} className='min-w-0 bg-card px-3 py-2.5'>
                    <p className='truncate text-body-small text-muted-foreground'>{label}</p>
                    <p className='mt-0.5 text-body'>
                      <TextBone className='w-[5em]' />
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className='grid gap-3'>
            <p className='text-card-title text-muted-foreground'>Over time</p>
            <Skeleton className='h-56 rounded-lg' />
          </div>
          <div className='grid gap-3'>
            <p className='text-card-title text-muted-foreground'>Transactions</p>
            <ul className='-mx-3'>
              <TileRowsSkeleton count={3} />
            </ul>
          </div>
        </div>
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
        {back}
        {close}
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
        {back}
        <Button variant='ghost' size='sm' onClick={onClose}>
          Close
        </Button>
      </LoadErrorState>
    );
  return (
    <MerchantDetail
      key={merchant.id}
      merchant={merchant}
      onBack={onBack}
      backLabel={backLabel}
      keepListView={keepListView}
      onClose={onClose}
    />
  );
}
