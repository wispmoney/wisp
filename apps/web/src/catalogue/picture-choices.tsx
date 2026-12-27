import {useState} from 'react';

import {PictureChoice, type PictureOption} from '@/components/core/picture-choice';
import {ThemePicture} from '@/features/settings/components/theme-picture';
import type {Theme} from '@/providers/theme-context';

import {Chapter, ForcedWithin, Specimen} from './parts';

const OPTIONS: PictureOption<Theme>[] = [
  {value: 'light', label: 'Light', picture: <ThemePicture theme='light' />},
  {value: 'dark', label: 'Dark', picture: <ThemePicture theme='dark' />},
  {value: 'system', label: 'System', picture: <ThemePicture theme='system' />},
];

function Demo() {
  const [theme, setTheme] = useState<Theme>('system');
  return <PictureChoice label='Theme' options={OPTIONS} value={theme} onValueChange={setTheme} />;
}

export function PictureChoices() {
  return (
    <Chapter id='picture-choices' title='Choice by picture'>
      <div className='flex max-w-120 flex-col gap-8'>
        <Specimen state='One chosen'>
          <div data-sample='picture-choice'>
            <Demo />
          </div>
        </Specimen>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <Specimen key={force} state={{hover: 'Hover', focus: 'Focus', press: 'Press'}[force]}>
            <ForcedWithin
              data-sample={`picture-choice-${force}`}
              parts='[role="radio"]:nth-of-type(2)'
              force={force}
            >
              <PictureChoice
                label='Theme'
                options={OPTIONS}
                value='light'
                onValueChange={() => undefined}
              />
            </ForcedWithin>
          </Specimen>
        ))}
      </div>
    </Chapter>
  );
}
