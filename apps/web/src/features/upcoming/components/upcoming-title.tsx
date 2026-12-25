import {ArrowLeft, CircleAlert, Repeat} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {IconButton} from '@/components/core/icon-button';

export type TitleProps = {
  late?: number;
  onLate?: () => void;
  onAll?: () => void;
  onBack?: () => void;
  waits?: boolean;
};

export function UpcomingTitle({late = 0, onLate, onAll, onBack, waits = false}: TitleProps) {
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
      {late > 0 && (
        <Button
          variant='header'
          icon={<CircleAlert className='text-attention' />}
          onClick={onLate}
          className='tabular-nums'
        >
          {late}
          <span className='max-sm:sr-only'> late</span>
        </Button>
      )}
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
