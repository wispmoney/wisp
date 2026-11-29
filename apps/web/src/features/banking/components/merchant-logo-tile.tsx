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
  /** The fallback icon's size, for tiles smaller than the default. */
  iconClassName?: string;
};

const TILE_SHAPE = 'h-9 w-9 shrink-0 rounded-full';
const NEUTRAL_TILE =
  'border border-transaction-tile-border bg-transaction-tile text-transaction-tile-foreground';
const PLATE_TILE = 'border border-bank-logo-plate-border bg-bank-logo-plate';

/**
 * The round tile before a transaction's name: the merchant's logo when the API has one, otherwise
 * the category icon. By default either is drawn in the category's colour on its tile, so logos and
 * icons read as one set; with brand colours chosen in Appearance, the original logo sits on a
 * plate. Own transfers and currency exchanges (internal movements) and uncategorised rows,
 * including merchant groups, use the neutral tile.
 */
export function MerchantLogoTile({
  transaction,
  className,
  iconClassName = 'h-4 w-4',
}: MerchantLogoTileProps) {
  const filterId = useId();
  const [logoStyle] = useMerchantLogoStyle();
  const brand = logoStyle === 'brand';
  const src = transaction.merchantLogoUrl
    ? `${import.meta.env.VITE_API_URL}${transaction.merchantLogoUrl}${brand ? '' : '/mask-v3'}`
    : null;
  // A logo that fails to load falls back to the category icon until the URL changes.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const category = toBankTransactionCategory(transaction.category);
  const activity = transaction.cashFlowTreatment === 'INTERNAL';

  if (!src || src === failedSrc) {
    return (
      <BankTransactionCategoryIcon
        category={category}
        activity={activity}
        data-testid='merchant-logo-tile'
        className={cn(TILE_SHAPE, (activity || !category) && NEUTRAL_TILE, className)}
        iconClassName={iconClassName}
      />
    );
  }

  const categoryMeta = !activity && category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  return (
    <span
      aria-hidden='true'
      data-testid='merchant-logo-tile'
      className={cn(
        'relative inline-flex overflow-hidden',
        TILE_SHAPE,
        brand
          ? PLATE_TILE
          : categoryMeta
            ? cn('border', categoryMeta.colorClassName)
            : NEUTRAL_TILE,
        className,
      )}
    >
      {/* Keep ordinary authenticated image loading; cross-origin CSS masks omit API cookies. */}
      {!brand && (
        <svg aria-hidden='true' className='absolute h-0 w-0 overflow-hidden'>
          <defs>
            <filter id={filterId} colorInterpolationFilters='sRGB'>
              <feFlood
                floodColor={categoryMeta?.color ?? 'var(--color-transaction-tile-foreground)'}
              />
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
        style={brand ? undefined : {filter: `url("#${filterId}")`}}
        onError={() => setFailedSrc(src)}
      />
    </span>
  );
}
