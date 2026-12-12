import Logo from '@/assets/logo';
import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {MerchantLogoStyle, useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';
import {cn} from '@/utils/cn';

const OPTIONS: {value: MerchantLogoStyle; label: string}[] = [
  {value: 'category', label: 'Category colours'},
  {value: 'brand', label: 'Brand colours'},
];

/** Wisp's own logo as a merchant's in each style: a category's colours, or its own on its Midnight tile. */
function SampleLogo({style}: {style: MerchantLogoStyle}) {
  const brand = style === 'brand';
  return (
    <span
      aria-hidden='true'
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full border',
        brand
          ? 'border-border bg-(--swatch-midnight) bg-clip-padding'
          : BANK_TRANSACTION_CATEGORY_META.GROCERIES.colorClassName,
      )}
    >
      <Logo colours={brand ? 'reversed' : 'single'} className='size-3.5!' />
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
