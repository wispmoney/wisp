import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {allSeries} from '@/features/banking/utils/hidden-series';
import {TransactionSteps} from '@/features/transactions/components/details/transaction-details';
import {useGetRecurringPayments} from '@/features/upcoming/api/use-get-recurring-payments';
import {useLocalDate} from '@/hooks/use-local-date';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function TransactionContent({
  id,
  open,
  from,
  slot,
  headerRef,
  onBack,
  onOpen,
}: DetailsContentProps) {
  const kept = useLeftDetails();
  const seriesBelow = from?.kind === 'recurring' ? from.id : undefined;
  useGetRecurringPayments(seriesBelow ?? '', {enabled: seriesBelow !== undefined});
  const {data: lists} = useGetRecurringSeries(useLocalDate(), {enabled: false});
  const series = lists && allSeries(lists).find(({key}) => key === seriesBelow);
  return (
    <TransactionSteps
      transactionId={id}
      open={open}
      recurring={seriesBelow ? (series?.direction ?? 'EXPENSE') : undefined}
      onOpenSeries={(key) => onOpen({kind: 'recurring', id: key}, kept.left())}
      onOpenTransaction={(next) => onOpen({kind: 'transaction', id: next}, kept.left())}
      onOpenMerchant={(merchant) => onOpen({kind: 'merchant', id: merchant}, kept.left())}
    >
      {({children, ...header}) => (
        <InDetailsSlot
          slot={slot}
          headerRef={headerRef}
          header={{...header, onBack: header.onBack ?? onBack}}
          kept={kept}
        >
          {children}
        </InDetailsSlot>
      )}
    </TransactionSteps>
  );
}
