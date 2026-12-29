import {Repeat} from 'lucide-react';
import {useRef} from 'react';

import {Button} from '@/components/core/button';
import {roomInAnyFont} from '@/components/core/page-look';
import {TitleLine} from '@/components/core/title-line';
import {useTitleFont} from '@/components/core/use-title-font';

import {UPCOMING_TITLE} from '../schedule-look';

export type TitleProps = {
  onAll?: () => void;
  isAllOpen?: boolean;
  waits?: boolean;
};

export function UpcomingTitle({onAll, isAllOpen = false, waits = false}: TitleProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const font = useTitleFont(title);
  return (
    <TitleLine
      tools={
        onAll && (
          <Button
            variant='header'
            disabled={waits}
            data-open-all
            aria-expanded={isAllOpen}
            icon={<Repeat className='max-sm:hidden' />}
            onClick={onAll}
          >
            All recurring
          </Button>
        )
      }
    >
      <h1
        ref={title}
        tabIndex={-1}
        style={roomInAnyFont('Upcoming')}
        className={`${font} ${UPCOMING_TITLE}`}
      >
        Upcoming
      </h1>
    </TitleLine>
  );
}
