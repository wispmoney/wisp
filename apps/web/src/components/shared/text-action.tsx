import {forwardRef} from 'react';

import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

type TextActionProps = Omit<ButtonProps, 'variant' | 'size'> & {
  destructive?: boolean;
  atEnd?: boolean;
  size?: 'sm' | 'wrapping';
};

export const TextAction = forwardRef<HTMLButtonElement, TextActionProps>(
  ({destructive = false, atEnd = false, size = 'sm', className, ...props}, ref) => (
    <Button
      ref={ref}
      variant={destructive ? 'destructiveGhost' : 'ghost'}
      size={size}
      className={cn(
        'w-fit px-2 font-normal',
        !destructive && 'text-primary hover:text-primary',
        atEnd && 'justify-end',
        className,
      )}
      {...props}
    />
  ),
);
TextAction.displayName = 'TextAction';
