import {PropertyRow} from '@/components/shared/property-list';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useTheme} from '@/hooks/use-theme';
import {Theme} from '@/providers/theme-context';

const OPTIONS: {value: Theme; label: string}[] = [
  {value: 'light', label: 'Light'},
  {value: 'dark', label: 'Dark'},
  {value: 'system', label: 'System'},
];

export function ThemeSwitcher() {
  const {theme, setTheme} = useTheme();

  return (
    <PropertyRow id='setting-theme' label='Theme'>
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
        {OPTIONS.map(({value, label}) => (
          <ToggleGroupItem key={value} value={value}>
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </PropertyRow>
  );
}
