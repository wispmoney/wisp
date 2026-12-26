import type {MerchantGroupListItem} from '@wisp/contracts';

import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {cn} from '@/utils/cn';

export function MerchantRow({
  merchant,
  detail,
  amount,
  amountClassName,
  onSelect,
}: {
  merchant: Pick<MerchantGroupListItem, 'id' | 'name' | 'logoUrl' | 'mainCategory'>;
  detail: React.ReactNode;
  amount: string;
  amountClassName?: string;
  onSelect: (merchantId: string) => void;
}) {
  return (
    <button
      type='button'
      onClick={() => onSelect(merchant.id)}
      className='grid min-h-15 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left text-body hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      <MerchantMark merchant={merchant} size='older' />
      <span className='min-w-0'>
        <span className='line-clamp-2 wrap-anywhere'>{merchant.name}</span>
        <span className='block text-body-small text-muted-foreground'>{detail}</span>
      </span>
      <span className={cn('numeric whitespace-nowrap', amountClassName)}>{amount}</span>
    </button>
  );
}
