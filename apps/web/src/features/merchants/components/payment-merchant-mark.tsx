import type {BankTransaction} from '@wisp/contracts';

import {MarkBone} from '@/components/core/mark';
import {MerchantMark} from '@/features/banking/components/merchant-mark';

import {useGetMerchant} from '../api/use-get-merchant';

export function PaymentMerchantMark({
  payment,
  name,
}: {
  payment: Pick<BankTransaction, 'merchantGroupId' | 'merchantLogoUrl'>;
  name: string;
}) {
  const {merchant, isPending, fetchStatus} = useGetMerchant(payment.merchantGroupId ?? undefined);
  const isLoading = isPending && fetchStatus === 'fetching';
  if (isLoading && !payment.merchantLogoUrl) return <MarkBone size='identity' />;
  return (
    <MerchantMark
      merchant={{
        name,
        logoUrl: merchant?.logoUrl ?? payment.merchantLogoUrl,
        mainCategory: merchant?.mainCategory ?? null,
      }}
      size='identity'
    />
  );
}
