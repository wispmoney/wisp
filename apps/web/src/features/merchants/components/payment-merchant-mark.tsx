import type {BankTransaction} from '@wisp/contracts';

import {MarkBone, type MarkSize} from '@/components/core/mark';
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
  const {merchant, isPending, fetchStatus} = useGetMerchant(payment.merchantGroupId ?? undefined);
  const isLoading = isPending && fetchStatus === 'fetching';
  if (isLoading && !payment.merchantLogoUrl) return <MarkBone size={size} />;
  return (
    <MerchantMark
      merchant={{
        name,
        logoUrl: merchant?.logoUrl ?? payment.merchantLogoUrl,
        mainCategory: merchant?.mainCategory ?? null,
      }}
      size={size}
    />
  );
}
