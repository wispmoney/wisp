import {Repeat} from 'lucide-react';

import {Button} from '@/components/core/button';
import {TitleLine} from '@/components/core/title-line';

export type TitleProps = {
  onAll?: () => void;
  isAllOpen?: boolean;
  waits?: boolean;
};

export function UpcomingTitle({onAll, isAllOpen = false, waits = false}: TitleProps) {
  return (
    <TitleLine
      serifTitle='Upcoming'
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
        tabIndex={-1}
        className='min-w-0 pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none'
      >
        Upcoming
      </h1>
    </TitleLine>
  );
}
