import {ArrowLeft, Repeat} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';

export type TitleProps = {
  onAll?: () => void;
  onBack?: () => void;
  waits?: boolean;
};

export function UpcomingTitle({onAll, onBack, waits = false}: TitleProps) {
  const title = (text: ReactNode) => (
    <h1
      tabIndex={-1}
      className='min-w-0 pt-display-top font-display text-title text-[length:var(--text-title-fit)] text-ink outline-none'
    >
      {text}
    </h1>
  );
  return (
    <>
      {onBack && <IconButton variant='soft' label='Back' icon={<ArrowLeft />} onClick={onBack} />}
      {title(onBack ? 'All recurring' : 'Upcoming')}
      {onAll && (
        <Button
          variant='header'
          disabled={waits}
          data-open-all
          icon={<Repeat className='max-sm:hidden' />}
          onClick={onAll}
          className='ml-auto'
        >
          All recurring
        </Button>
      )}
    </>
  );
}
