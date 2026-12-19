import {ArrowDown, ArrowUp} from 'lucide-react';
import {useState} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';
import {Layer} from '@/components/core/layer';
import {Switch} from '@/components/core/switch';

import {HOME_SECTIONS, type SectionLayout, moved, shown} from '../utils/section-layout';

export function ArrangeHome({
  layout,
  onChange,
}: {
  layout: SectionLayout;
  onChange: (next: SectionLayout) => void;
}) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const last = layout.order.length - 1;
  return (
    <>
      <Button
        variant='text'
        className='self-start'
        onClick={(event) => setOpener(event.currentTarget)}
      >
        Arrange Home
      </Button>
      <Layer
        open={opener !== null}
        opener={opener}
        title='Arrange Home'
        onClose={() => setOpener(null)}
      >
        <ul data-testid='arrange-home'>
          {layout.order.map((key, index) => (
            <li key={key} className='flex items-center gap-1'>
              <div className='min-w-0 flex-1'>
                <Switch
                  label={HOME_SECTIONS[key]}
                  checked={!layout.hidden.includes(key)}
                  onCheckedChange={(show) => onChange(shown(layout, key, show))}
                />
              </div>
              <IconButton
                label={`Move ${HOME_SECTIONS[key]} up`}
                variant='soft'
                icon={<ArrowUp />}
                disabled={index === 0}
                onClick={() => onChange(moved(layout, key, -1))}
              />
              <IconButton
                label={`Move ${HOME_SECTIONS[key]} down`}
                variant='soft'
                icon={<ArrowDown />}
                disabled={index === last}
                onClick={() => onChange(moved(layout, key, 1))}
              />
            </li>
          ))}
        </ul>
      </Layer>
    </>
  );
}
