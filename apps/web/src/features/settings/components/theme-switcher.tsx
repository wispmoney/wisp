import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useTheme} from '@/hooks/use-theme';
import {Theme} from '@/providers/theme-context';
import {cn} from '@/utils/cn';

const OPTIONS: {value: Theme; label: string; swatch: string}[] = [
  {value: 'light', label: 'Light', swatch: 'bg-(--swatch-light)'},
  {value: 'dark', label: 'Dark', swatch: 'bg-(--swatch-dark)'},
  {
    value: 'system',
    label: 'System',
    swatch: 'swatch-system',
  },
];

export function ThemeSwitcher() {
  const {theme, setTheme} = useTheme();

  return (
    // On a phone the options and their swatches need the row's whole width, so the label goes above them.
    <PropertyRow
      id='setting-theme'
      label='Theme'
      className='max-sm:grid-cols-1 max-sm:gap-y-1 max-sm:py-2'
    >
      <ToggleGroup
        type='single'
        variant='segment'
        size='segment'
        aria-label='Theme'
        value={theme}
        // Radix clears the value when the active item is clicked again; keep a theme selected.
        onValueChange={(value) => value && setTheme(value as Theme)}
        className='w-fit flex-wrap justify-start'
      >
        {OPTIONS.map(({value, label, swatch}) => (
          <ToggleGroupItem key={value} value={value}>
            <span
              aria-hidden='true'
              className={cn('size-3.5 shrink-0 rounded-full border border-input', swatch)}
            />
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PropertyRow>
  );
}
