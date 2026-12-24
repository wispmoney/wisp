import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

export function BankDot({className, ...props}: ComponentProps<'i'>) {
  return (
    <i
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full bg-negative', className)}
      {...props}
    />
  );
}
