import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
};

export function IconButton({label, icon, className, type = 'button', ...props}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        'inline-grid size-control shrink-0 place-items-center rounded-round text-ink',
        'transition-[background-color,scale,opacity] duration-press',
        'press hover:bg-row-hover focus-visible:rounded-focus focus-visible:focus-outline disabled:opacity-50',
        '[&_svg]:size-glyph [&_svg]:icon-stroke',
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
