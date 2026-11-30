import type {MerchantGroupListItem} from '@wisp/contracts';

import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';

export function MerchantTile({
  merchant,
  className,
}: {
  merchant: Pick<MerchantGroupListItem, 'logoUrl'>;
  className?: string;
}) {
  return (
    <MerchantLogoTile
      transaction={{
        merchantLogoUrl: merchant.logoUrl,
        category: null,
        cashFlowTreatment: 'EXPENSE',
      }}
      className={className}
    />
  );
}
