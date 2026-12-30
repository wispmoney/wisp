import {TransactionSteps} from '@/features/transactions/components/details/transaction-details';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function TransactionContent({
  id,
  open,
  slot,
  headerRef,
  onBack,
  onOpen,
}: DetailsContentProps) {
  const kept = useLeftDetails();
  return (
    <TransactionSteps
      transactionId={id}
      open={open}
      onOpenTransaction={(next) => onOpen({kind: 'transaction', id: next}, kept.left())}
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
