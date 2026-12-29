import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

export function UrgentDot({className, ...props}: ComponentProps<'i'>) {
  return (
    <i
      aria-hidden
      className={cn(
        'block size-urgent-dot shrink-0 rounded-full bg-negative ring-2 ring-paper',
        className,
      )}
      {...props}
    />
  );
}
