import {forwardRef} from 'react';

import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

export const TextAction = forwardRef<HTMLButtonElement, ButtonProps>(
  ({className, ...props}, ref) => (
    <Button
      ref={ref}
      variant='ghost'
      size='sm'
      className={cn('w-fit px-2 font-normal text-primary hover:text-primary', className)}
      {...props}
    />
  ),
);
TextAction.displayName = 'TextAction';
