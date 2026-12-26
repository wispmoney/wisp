import type {BankTransaction} from '@wisp/contracts';

import type {MarkSize} from '@/components/core/mark';
import {MerchantMark} from '@/features/banking/components/merchant-mark';

import {useGetMerchant} from '../api/use-get-merchant';

export function PaymentMerchantMark({
  payment,
  name,
  size,
}: {
  payment: Pick<BankTransaction, 'merchantGroupId' | 'merchantLogoUrl'>;
  name: string;
  size: MarkSize;
}) {
  const {merchant} = useGetMerchant(payment.merchantGroupId ?? undefined);
  return (
    <MerchantMark
      merchant={{
        name,
        logoUrl: payment.merchantLogoUrl,
        mainCategory: merchant?.mainCategory ?? null,
      }}
      size={size}
    />
  );
}
