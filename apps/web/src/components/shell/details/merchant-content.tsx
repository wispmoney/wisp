import {useRef, useState} from 'react';

import {PERIODS} from '@/components/charts/period-bar';
import {MerchantDetails} from '@/features/merchants/components/merchant-details';
import type {MerchantPlace} from '@/features/merchants/hooks/use-merchant-periods';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function MerchantContent({id, from, slot, headerRef, onBack, onOpen}: DetailsContentProps) {
  const place = useRef<MerchantPlace>(undefined);
  const kept = useLeftDetails(() => ({merchant: place.current}));
  const [returned] = useState(kept.before?.merchant);
  const [table, setTable] = useState(returned?.table);
  return (
    <InDetailsSlot
      slot={slot}
      headerRef={headerRef}
      header={{
        title: table ? PERIODS[table].title : 'Merchant',
        onBack: table ? () => setTable(undefined) : onBack,
      }}
      kept={kept}
    >
      <MerchantDetails
        id={id}
        table={table}
        onTable={setTable}
        returned={returned}
        placeRef={place}
        currentTransactionId={from?.kind === 'transaction' ? from.id : undefined}
        onOpenTransaction={(next) => onOpen({kind: 'transaction', id: next}, kept.left())}
      />
    </InDetailsSlot>
  );
}
