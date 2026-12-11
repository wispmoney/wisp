import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {MerchantLogoStyle, useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';
import {cn} from '@/utils/cn';

const OPTIONS: {value: MerchantLogoStyle; label: string}[] = [
  {value: 'category', label: 'Category colours'},
  {value: 'brand', label: 'Brand colours'},
];

/** A made-up coffee shop's logo in one style: its category's colours, or its own on its plate. */
function SampleLogo({style}: {style: MerchantLogoStyle}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-full border',
        style === 'brand'
          ? 'border-bank-logo-plate-border bg-(--swatch-coffee-plate) text-(--swatch-coffee-mark)'
          : BANK_TRANSACTION_CATEGORY_META.EATING_OUT.colorClassName,
      )}
    >
      <svg viewBox='0 0 24 24' className='size-2.5!'>
        <path fill='currentColor' d='M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z' />
        <path
          fill='none'
          stroke='currentColor'
          strokeWidth='2'
          d='M16 10h1.5a2.25 2.25 0 0 1 0 4.5H15.5'
        />
      </svg>
    </span>
  );
}

export function MerchantLogoStyleSwitcher() {
  const [style, setStyle] = useMerchantLogoStyle();

  return (
    // On a phone the options and their swatches need the row's whole width, so the label goes above them.
    <PropertyRow
      id='setting-merchant-logos'
      label='Merchant logos'
      className='max-sm:grid-cols-1 max-sm:gap-y-1 max-sm:py-2'
    >
      <ToggleGroup
        type='single'
        variant='segment'
        size='segment'
        aria-label='Merchant logos'
        value={style}
        // Radix clears the value when the active item is clicked again; keep a style selected.
        onValueChange={(value) => value && setStyle(value as MerchantLogoStyle)}
        className='w-fit flex-wrap justify-start'
      >
        {OPTIONS.map(({value, label}) => (
          <ToggleGroupItem key={value} value={value}>
            <SampleLogo style={value} />
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PropertyRow>
  );
}
