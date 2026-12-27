import {PictureChoice, type PictureOption} from '@/components/core/picture-choice';
import {PropertyGroup} from '@/components/core/property-row';
import {useTheme} from '@/hooks/use-theme';
import type {Theme} from '@/providers/theme-context';

import {ThemePicture} from './theme-picture';

const OPTIONS: PictureOption<Theme>[] = [
  {value: 'light', label: 'Light', picture: <ThemePicture theme='light' />},
  {value: 'dark', label: 'Dark', picture: <ThemePicture theme='dark' />},
  {value: 'system', label: 'System', picture: <ThemePicture theme='system' />},
];

export function ThemeSwitcher() {
  const {theme, setTheme} = useTheme();
  return (
    <PropertyGroup title='Theme'>
      <PictureChoice label='Theme' options={OPTIONS} value={theme} onValueChange={setTheme} />
    </PropertyGroup>
  );
}
