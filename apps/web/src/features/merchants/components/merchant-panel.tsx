import {ArrowLeft, FileQuestion, Store} from 'lucide-react';

import {PropertyHeader, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {TextBone, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {PANEL_CHART_HEIGHTS} from '@/features/dashboard/utils/panel-chart-heights';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {HttpError} from '@/utils/api';
import {cn} from '@/utils/cn';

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
          <PropertyHeader
            kind={{icon: Store, label: 'Merchant'}}
            underBack={Boolean(onBack)}
            amount={<TextBone className='w-[5em]' />}
            tile={<Skeleton className='size-7 rounded-full' />}
            title={
              <p className='text-body'>
                <TextBone className='w-[9em]' />
              </p>
            }
            caption={<TextBone className='w-[14em]' />}
          />
          <PropertyList>
            {['Average', 'How often', 'First payment', 'Latest payment'].map((label) => (
              <PropertyRow key={label} label={label}>
                <TextBone className='w-[5em]' />
              </PropertyRow>
            ))}
          </PropertyList>
          <div className='grid gap-3'>
            <p className='flex min-h-7 items-center text-card-title text-muted-foreground'>
              Over time
            </p>
            <Skeleton className={cn(PANEL_CHART_HEIGHTS.panel, 'rounded-lg')} />
          </div>
          <div className='grid gap-1'>
            <p className='flex min-h-7 items-center text-card-title text-muted-foreground'>
              Transactions
            </p>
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
      currentTransactionId={currentTransactionId}
      onClose={onClose}
    />
  );
}
