import type {BankTransactionCategory} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {MerchantLogoStyle, useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';
import {cn} from '@/utils/cn';

import {PREVIEW_OPTION_CLASS} from '../utils/preview-option';

const OPTIONS: {value: MerchantLogoStyle; label: string}[] = [
  {value: 'category', label: 'Category colours'},
  {value: 'brand', label: 'Brand colours'},
];

/**
 * Three well-known merchants in miniature: each a common kind of logo, made up and the same in both
 * previews, so only their colours differ. Brand colours are the merchants' own (`src/index.css`).
 */
const MERCHANTS: {
  key: string;
  mark: ReactNode;
  category: BankTransactionCategory;
  brandTile: string;
  nameWidth: string;
}[] = [
  {
    key: 'supermarket-wordmark',
    mark: (
      <path d='M6 8.5a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 0 3h-9A1.5 1.5 0 0 1 6 8.5zM6 13.5a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 0 3h-5A1.5 1.5 0 0 1 6 13.5zM16 13.5a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0z' />
    ),
    category: 'GROCERIES',
    brandTile: 'bg-(--logo-preview-supermarket-plate) text-(--logo-preview-supermarket)',
    nameWidth: 'w-3/5',
  },
  {
    key: 'music-symbol',
    mark: (
      <path d='M12 4c.6 4.2 3.8 7.4 8 8-4.2.6-7.4 3.8-8 8-.6-4.2-3.8-7.4-8-8 4.2-.6 7.4-3.8 8-8z' />
    ),
    category: 'ENTERTAINMENT',
    brandTile: 'bg-(--logo-preview-music) text-(--logo-preview-music-mark)',
    nameWidth: 'w-1/2',
  },
  {
    key: 'video-lettermark',
    mark: <path d='M5 18V6h3.2l3.8 5.5L15.8 6H19v12h-3v-7l-4 5.5L8 11v7z' />,
    category: 'ENTERTAINMENT',
    brandTile: 'bg-(--logo-preview-video-plate) text-(--logo-preview-video)',
    nameWidth: 'w-2/3',
  },
];

/** A short transaction list in miniature: each row's tile in the style, a name and an amount. */
function Preview({style}: {style: MerchantLogoStyle}) {
  return (
    <span
      aria-hidden='true'
      className='flex aspect-[16/10] w-full flex-col justify-center gap-2 overflow-hidden rounded-md border bg-background px-2.5'
    >
      {MERCHANTS.map(({key, mark, category, brandTile, nameWidth}) => (
        <span key={key} className='flex items-center gap-2'>
          <span
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded-full border',
              style === 'brand'
                ? cn('border-bank-logo-plate-border', brandTile)
                : BANK_TRANSACTION_CATEGORY_META[category].colorClassName,
            )}
          >
            <svg viewBox='0 0 24 24' className='size-3.5 fill-current'>
              {mark}
            </svg>
          </span>
          <span className='flex min-w-0 flex-1 flex-col gap-1'>
            <span className={cn('h-1.5 rounded-full bg-foreground/70', nameWidth)} />
            <span className='h-1 w-1/3 rounded-full bg-muted-foreground/40' />
          </span>
          <span className='h-1.5 w-1/6 shrink-0 rounded-full bg-foreground/70' />
        </span>
      ))}
    </span>
  );
}

/** How merchant logos look before transactions, as preview tiles beside the theme's. */
export function MerchantLogoStyleSwitcher() {
  const [style, setStyle] = useMerchantLogoStyle();

  return (
    <ToggleGroup
      type='single'
      aria-labelledby='merchant-logos-heading'
      value={style}
      // Radix clears the value when the active item is clicked again; keep a style selected.
      onValueChange={(value) => value && setStyle(value as MerchantLogoStyle)}
      // Three columns from md, so the tiles line up with the theme's above.
      className='grid grid-cols-2 items-stretch gap-2 md:grid-cols-3'
    >
      {OPTIONS.map(({value, label}) => (
        <ToggleGroupItem key={value} value={value} className={PREVIEW_OPTION_CLASS}>
          <Preview style={value} />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
