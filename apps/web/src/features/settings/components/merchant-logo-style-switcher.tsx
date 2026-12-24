import {Leaf} from 'lucide-react';

import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {MerchantLogoStyle, useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';
import {cn} from '@/utils/cn';

const OPTIONS: {value: MerchantLogoStyle; label: string}[] = [
  {value: 'category', label: 'Category colours'},
  {value: 'brand', label: 'Brand colours'},
];

function SampleLogo({style}: {style: MerchantLogoStyle}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full border',
        style === 'brand'
          ? 'border-rule bg-bloom-start bg-clip-padding text-on-action'
          : BANK_TRANSACTION_CATEGORY_META.GROCERIES.colorClassName,
      )}
    >
      <Leaf className='size-3!' />
    </span>
  );
}

export function MerchantLogoStyleSwitcher() {
  const [style, setStyle] = useMerchantLogoStyle();

  return (
    <PropertyRow label='Merchant logos' stackOnPhone>
      <ToggleGroup
        type='single'
        variant='segment'
        size='segment'
        aria-label='Merchant logos'
        value={style}
        // Radix: a single ToggleGroup clears its value when the active item is clicked again.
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
