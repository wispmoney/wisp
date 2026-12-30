import {Link, type LinkComponentProps} from '@tanstack/react-router';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const ICON_BUTTON = cn(
  'inline-grid shrink-0 place-items-center rounded-round text-ink',
  'transition-[background-color,color,scale,opacity] duration-press',
  'focus-inside hit-area press disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:icon-stroke',
);

const BARE = 'size-control hover-fill [&_svg]:size-glyph';

const VARIANTS = {
  bare: BARE,
  step: cn(BARE, 'max-wide:text-ink-quiet'),
  chosen: cn(
    BARE,
    'text-action before:absolute before:inset-1 before:-z-1 before:rounded-round before:bg-tint wide:before:rounded-field',
    'forced-edge',
  ),
  place: cn(BARE, 'aria-[current=page]:text-action'),
  inverse:
    'size-control hover-fill text-paper [--color-row-hover:var(--color-inverse-hover)] [&_svg]:size-notice-glyph',
  field:
    'size-control text-ink-quiet enabled:not-aria-disabled:hover:text-action [&_svg]:size-field-glyph',
  soft: cn(
    'size-layer-button bg-surface not-disabled:hover:text-action [&_svg]:size-layer-glyph',
    'forced-edge',
  ),
} as const;

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  variant?: keyof typeof VARIANTS;
  locked?: boolean;
  mark?: ReactNode;
};

export function IconButton({
  label,
  icon,
  variant = 'bare',
  locked = false,
  mark,
  className,
  type = 'button',
  onClick,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-disabled={locked || undefined}
      onClick={locked ? undefined : onClick}
      className={cn(ICON_BUTTON, VARIANTS[variant], className)}
      {...props}
    >
      {icon}
      {mark && <span className='absolute top-urgent-dot right-urgent-dot'>{mark}</span>}
    </button>
  );
}

export const PlaceMark = () => (
  <span
    aria-hidden
    className='absolute inset-x-0 -bottom-[calc((var(--spacing-mast)-var(--spacing-control))/2+1px)] hidden h-0.5 rounded-xs bg-action wide:in-aria-[current=page]:block forced-colors:h-1 forced-colors:bg-forced-edge'
  />
);

type IconLinkProps = Omit<LinkComponentProps<'a'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  variant?: 'bare' | 'soft' | 'place';
  mark?: ReactNode;
};

export function IconLink({
  label,
  icon,
  variant = 'bare',
  mark,
  className,
  ...props
}: IconLinkProps) {
  return (
    <Link aria-label={label} className={cn(ICON_BUTTON, VARIANTS[variant], className)} {...props}>
      {icon}
      {mark}
    </Link>
  );
}
