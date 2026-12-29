import {Repeat} from 'lucide-react';

import {Button} from '@/components/core/button';
import {PageTitle} from '@/components/core/page-title';
import {TitleLine} from '@/components/core/title-line';

export type TitleProps = {
  onAll?: () => void;
  isAllOpen?: boolean;
  waits?: boolean;
};

export function UpcomingTitle({onAll, isAllOpen = false, waits = false}: TitleProps) {
  return (
    <TitleLine
      tools={
        onAll && (
          <Button
            variant='header'
            disabled={waits}
            data-open-all
            aria-expanded={isAllOpen}
            icon={<Repeat />}
            className='max-sm:[&>.icon-line]:hidden'
            onClick={onAll}
          >
            All recurring
          </Button>
        )
      }
    >
      <PageTitle tabIndex={-1}>Upcoming</PageTitle>
    </TitleLine>
  );
}
