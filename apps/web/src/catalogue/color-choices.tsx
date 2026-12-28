import {TAG_COLORS, type TagColor} from '@wisp/contracts';
import {useState} from 'react';

import {ColorChoice} from '@/components/core/color-choice';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';

import {Chapter, ForcedWithin, Specimen} from './parts';

const OPTIONS = TAG_COLORS.map((value) => ({value, ...TAG_COLOR_META[value]}));

function Demo() {
  const [color, setColor] = useState<TagColor>('blue');
  return <ColorChoice label='Colour' options={OPTIONS} value={color} onValueChange={setColor} />;
}

export function ColorChoices() {
  return (
    <Chapter id='color-choices' title='Choice by colour'>
      <div className='flex max-w-120 flex-col gap-8'>
        <Specimen state='One chosen'>
          <div data-sample='color-choice'>
            <Demo />
          </div>
        </Specimen>
        <Specimen state='While saving'>
          <div data-sample='color-choice-busy'>
            <ColorChoice
              busy
              label='Colour'
              options={OPTIONS}
              value='teal'
              onValueChange={() => undefined}
            />
          </div>
        </Specimen>
        {(['hover', 'focus', 'press'] as const).map((force) => (
          <Specimen key={force} state={{hover: 'Hover', focus: 'Focus', press: 'Press'}[force]}>
            <ForcedWithin
              data-sample={`color-choice-${force}`}
              parts='[role="radio"]:nth-of-type(2)'
              force={force}
            >
              <ColorChoice
                label='Colour'
                options={OPTIONS}
                value='blue'
                onValueChange={() => undefined}
              />
            </ForcedWithin>
          </Specimen>
        ))}
      </div>
    </Chapter>
  );
}
