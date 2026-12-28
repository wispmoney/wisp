import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {cn} from '@/utils/cn';

export const ResetButton = ({isPicked, onReset}: {isPicked: boolean; onReset?: () => void}) => (
  <Button
    variant='text'
    className={cn('ml-auto shrink-0', !isPicked && 'invisible')}
    onClick={onReset}
  >
    Reset
  </Button>
);

export function FigureBesideReset({
  isPicked = false,
  onReset,
  children,
}: {
  isPicked?: boolean;
  onReset?: () => void;
  children: ReactNode;
}) {
  return (
    <div className='flex items-center gap-x-reading-gap'>
      <div className='@container min-h-total min-w-0 flex-1 content-center [--figure-beside:--spacing(7)]'>
        {children}
      </div>
      <ResetButton isPicked={isPicked} onReset={onReset} />
    </div>
  );
}

export const Reason = ({children}: {children: ReactNode}) => (
  <span className='font-text text-detail text-balance text-ink-quiet'>{children}</span>
);
