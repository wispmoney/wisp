import {Link, type LinkComponentProps} from '@tanstack/react-router';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const ICON_BUTTON = cn(
  'inline-grid shrink-0 place-items-center rounded-round text-ink',
  'transition-[background-color,color,scale,opacity] duration-press',
  'focus-inside hit-area press disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:icon-stroke',
);

const VARIANTS = {
  bare: 'size-control hover-fill [&_svg]:size-glyph',
  inverse:
    'size-control hover-fill text-paper [--color-row-hover:var(--color-inverse-hover)] [&_svg]:size-notice-glyph',
  field:
    'size-control text-ink-quiet enabled:not-aria-disabled:hover:text-action [&_svg]:size-field-glyph',
  soft: 'size-layer-button bg-surface not-disabled:hover:text-action [&_svg]:size-layer-glyph',
} as const;

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  variant?: keyof typeof VARIANTS;
  locked?: boolean;
};

export function IconButton({
  label,
  icon,
  variant = 'bare',
  locked = false,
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
    </button>
  );
}

type IconLinkProps = Omit<LinkComponentProps<'a'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  variant?: 'bare' | 'soft';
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
