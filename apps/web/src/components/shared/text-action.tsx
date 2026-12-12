import {forwardRef} from 'react';

import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

type TextActionProps = Omit<ButtonProps, 'variant' | 'size'> & {
  /** Deletes or revokes what its row is about. */
  destructive?: boolean;
};

export const TextAction = forwardRef<HTMLButtonElement, TextActionProps>(
  ({destructive = false, className, ...props}, ref) => (
    <Button
      ref={ref}
      variant={destructive ? 'destructiveGhost' : 'ghost'}
      size='sm'
      className={cn(
        'w-fit px-2 font-normal',
        !destructive && 'text-primary hover:text-primary',
        className,
      )}
      {...props}
    />
  ),
);
TextAction.displayName = 'TextAction';
