import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  /** What the button does, read by screen readers and shown nowhere else. */
  label: string;
  icon: ReactNode;
};

export function IconButton({label, icon, className, type = 'button', ...props}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        'relative inline-grid size-round shrink-0 place-items-center rounded-full bg-surface text-ink',
        'transition-[background-color,transform] duration-press wide:rounded-input',
        'after:absolute after:inset-[calc((var(--spacing-round)-max(var(--spacing-round),var(--spacing-control)))/2)]',
        'hover:bg-row-hover focus-visible:focus-outline enabled:active:scale-97 disabled:opacity-50',
        '[&_svg]:size-5.25 [&_svg]:icon-stroke wide:[&_svg]:size-4.5',
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
