import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const VARIANTS = {
  bare: 'size-control hover-fill [&_svg]:size-glyph',
  inverse:
    'size-control hover-fill text-paper [--color-row-hover:var(--color-inverse-hover)] [&_svg]:size-notice-glyph',
  soft: 'size-layer-button bg-surface enabled:hover:text-action [&_svg]:size-layer-glyph',
} as const;

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  variant?: keyof typeof VARIANTS;
};

export function IconButton({
  label,
  icon,
  variant = 'bare',
  className,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        'inline-grid shrink-0 cursor-pointer place-items-center rounded-round text-ink disabled:cursor-default',
        'transition-[background-color,color,scale,opacity] duration-press',
        'hit-area press disabled:opacity-50 [&_svg]:icon-stroke',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
