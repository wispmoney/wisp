import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {MerchantLogoStyle, useMerchantLogoStyle} from '@/hooks/use-merchant-logo-style';

const OPTIONS: {value: MerchantLogoStyle; label: string}[] = [
  {value: 'category', label: 'Category colours'},
  {value: 'brand', label: 'Brand colours'},
];

export function MerchantLogoStyleSwitcher() {
  const [style, setStyle] = useMerchantLogoStyle();

  return (
    <PropertyRow id='setting-merchant-logos' label='Merchant logos'>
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
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PropertyRow>
  );
}
