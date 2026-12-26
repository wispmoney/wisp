import {BankTransaction} from '@wisp/contracts';
import {useId, useState} from 'react';

import {useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';
import {cn} from '@/utils/cn';

import {BANK_TRANSACTION_CATEGORY_META} from '../utils/bank-transaction-category-meta';
import {toBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

type MerchantLogoTileProps = {
  transaction: Pick<BankTransaction, 'merchantLogoUrl' | 'category' | 'cashFlowTreatment'>;
  className?: string;
  iconClassName?: string;
};

const TILE_SHAPE = 'h-9 w-9 shrink-0 rounded-full border';
const PLATE_TILE = 'border-border bg-bank-logo-plate bg-clip-padding';

export function MerchantLogoTile({
  transaction,
  className,
  iconClassName = 'h-4 w-4',
}: MerchantLogoTileProps) {
  const [logoStyle] = useMerchantLogoStyle();
  const brand = logoStyle === 'brand';
  const src = transaction.merchantLogoUrl
    ? `${import.meta.env.VITE_API_URL}${transaction.merchantLogoUrl}${brand ? '' : '/mask-v3'}`
    : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const category = toBankTransactionCategory(transaction.category);
  const activity = transaction.cashFlowTreatment === 'INTERNAL';
  const categoryMeta = !activity && category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const recipe = categoryMeta?.colorClassName ?? 'transaction-tile';

  if (!src || src === failedSrc) {
    return (
      <BankTransactionCategoryIcon
        category={category}
        activity={activity}
        data-testid='merchant-logo-tile'
        className={cn(TILE_SHAPE, recipe, className)}
        iconClassName={iconClassName}
      />
    );
  }

  return (
    <LogoImage
      src={src}
      tint={brand ? undefined : (categoryMeta?.color ?? 'var(--color-transaction-tile-foreground)')}
      className={cn(!brand && recipe, className)}
      onError={() => setFailedSrc(src)}
    />
  );
}

export function LogoImage({
  src,
  tint,
  className,
  onError,
}: {
  src: string;
  tint?: string;
  className?: string;
  onError?: () => void;
}) {
  const filterId = useId();
  return (
    <span
      aria-hidden='true'
      data-testid='merchant-logo-tile'
      className={cn(
        'relative inline-flex overflow-hidden',
        TILE_SHAPE,
        !tint && PLATE_TILE,
        className,
      )}
    >
      {/* https://www.w3.org/TR/css-masking-1/#the-mask-image: a cross-origin mask image is fetched without cookies. */}
      {tint && (
        <svg aria-hidden='true' className='absolute h-0 w-0 overflow-hidden'>
          <defs>
            <filter id={filterId} colorInterpolationFilters='sRGB'>
              <feFlood floodColor={tint} />
              <feComposite in2='SourceAlpha' operator='in' />
            </filter>
          </defs>
        </svg>
      )}
      <img
        src={src}
        alt=''
        loading='lazy'
        className='h-full w-full object-cover'
        style={tint ? {filter: `url("#${filterId}")`} : undefined}
        onError={onError}
      />
    </span>
  );
}
