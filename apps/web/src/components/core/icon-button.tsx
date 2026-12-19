import {Link, type LinkComponentProps} from '@tanstack/react-router';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const ICON_BUTTON = cn(
  'inline-grid size-control shrink-0 cursor-pointer place-items-center rounded-round text-ink disabled:cursor-default',
  'transition-[background-color,scale,opacity] duration-press',
  'hit-area press hover-fill disabled:opacity-50',
  '[&_svg]:size-glyph [&_svg]:icon-stroke',
);

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
};

export function IconButton({label, icon, className, type = 'button', ...props}: IconButtonProps) {
  return (
    <button type={type} aria-label={label} className={cn(ICON_BUTTON, className)} {...props}>
      {icon}
    </button>
  );
}

type IconLinkProps = Omit<LinkComponentProps<'a'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
  mark?: ReactNode;
};

export function IconLink({label, icon, mark, className, ...props}: IconLinkProps) {
  return (
    <Link aria-label={label} className={cn(ICON_BUTTON, className)} {...props}>
      {icon}
      {mark}
    </Link>
  );
}
