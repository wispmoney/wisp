import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

export function MarkColumn({className, ...props}: ComponentProps<'span'>) {
  return <span className={cn('grid w-mark shrink-0 place-items-center', className)} {...props} />;
}
