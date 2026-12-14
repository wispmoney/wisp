import {forwardRef} from 'react';

import {Button, type ButtonProps} from '@/components/ui/button';
import {cn} from '@/utils/cn';

type TextActionProps = Omit<ButtonProps, 'variant' | 'size'> & {
  /** Deletes or revokes what its row is about. */
  destructive?: boolean;
  /** Keeps a short label on its row's right edge, where a touch target is wider than the label. */
  atEnd?: boolean;
  /** `wrapping` lets a long label take several lines. */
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
