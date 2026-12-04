import {ArrowLeft, FileQuestion} from 'lucide-react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {TextBone, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {HttpError} from '@/utils/api';

import {useGetMerchant} from '../api/use-get-merchant';
import {MerchantDetail, MerchantPanelButtons} from './merchant-detail';

export function MerchantPanel({
  id,
  onBack,
  backLabel = 'All merchants',
  keepListView,
  currentTransactionId,
  onClose,
}: {
  id: string;
  onBack?: () => void;
  backLabel?: string;
  keepListView?: boolean;
  currentTransactionId?: string;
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
      // Back and Close stay where the loaded merchant puts them, so the panel can be left before it loads.
      <div className='@container relative grid grid-cols-1 gap-5'>
        <MerchantPanelButtons onBack={onBack} backLabel={backLabel} onClose={onClose} />
        <div role='img' aria-label='Loading merchant' className='grid grid-cols-1 gap-5'>
          <div className='grid justify-items-center gap-2 px-10'>
            <Skeleton className='size-14 rounded-full' />
            <Skeleton className='mt-1 h-5 w-1/2' />
            <Skeleton className='h-9 w-2/5' />
            <Skeleton className='h-4 w-3/5' />
          </div>
          <div className='grid grid-cols-1 overflow-hidden rounded-lg border bg-card @xs:grid-cols-2 [&>div+div]:border-t @xs:[&>div:nth-child(2)]:border-t-0 @xs:[&>div:nth-child(even)]:border-l'>
            {['Average payment', 'How often', 'First payment', 'Latest payment'].map((label) => (
              <div key={label} className='min-w-0 px-4 py-3'>
                <p className='truncate text-label text-muted-foreground'>{label}</p>
                <p className='mt-0.5 text-body'>
                  <TextBone className='w-[5em]' />
                </p>
              </div>
            ))}
          </div>
          <div className='grid gap-2'>
            <p className='px-1 text-card-title text-muted-foreground'>Over time</p>
            <Skeleton className='h-62 rounded-lg' />
          </div>
          <div className='grid gap-2'>
            <p className='px-1 text-card-title text-muted-foreground'>Transactions</p>
            <ul className='divide-y overflow-hidden rounded-lg border bg-card'>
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
      currentTransactionId={currentTransactionId}
      onClose={onClose}
    />
  );
}
