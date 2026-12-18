import type {RecurringSeries} from '@wisp/contracts';

import {cn} from '@/utils/cn';

import {MerchantLogoTile} from './merchant-logo-tile';

const SIZES = {
  default: {tile: undefined, icon: undefined},
  day: {tile: 'size-5', icon: 'size-3'},
  chip: {tile: 'size-4', icon: 'size-2.5'},
};

export function SeriesTile({
  series,
  size = 'default',
  className,
}: {
  series: Pick<RecurringSeries, 'merchantLogoUrl' | 'category' | 'direction'>;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <MerchantLogoTile
      transaction={{
        merchantLogoUrl: series.merchantLogoUrl,
        category: series.category,
        cashFlowTreatment: series.direction,
      }}
      className={cn(SIZES[size].tile, className)}
      iconClassName={SIZES[size].icon}
    />
  );
}
