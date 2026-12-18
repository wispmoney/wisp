import {LoaderCircle} from 'lucide-react';
import type {ComponentProps, MouseEvent, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const VARIANTS = {
  primary: cn(
    'flex min-h-input w-full justify-center gap-2.5 rounded-action bg-action px-4 text-button text-on-action',
    'hover:brightness-93 disabled:opacity-50 [&_svg]:size-4.5',
  ),
  soft: cn(
    'min-h-control gap-soft-gap rounded-action bg-surface px-3.25 text-control text-ink',
    'wide:border wide:border-rule wide:bg-paper wide:hover:text-action',
    'disabled:opacity-50 [&_svg]:size-soft-glyph',
  ),
  text: cn(
    'min-h-link gap-link-gap text-link text-action',
    'underline-offset-3 hover:underline disabled:text-ink-quiet [&_svg]:size-4',
  ),
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

type ButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  variant?: ButtonVariant;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  busy?: boolean;
  children: ReactNode;
};

const ignore = (event: MouseEvent<HTMLButtonElement>) => event.preventDefault();

export function Button({
  variant = 'primary',
  icon,
  trailingIcon,
  busy = false,
  className,
  children,
  onClick,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? ignore : onClick}
      className={cn(
        'inline-flex items-center font-text transition-[background-color,color,scale,opacity,filter] duration-press',
        'press focus-visible:rounded-focus focus-visible:focus-outline [&_svg]:shrink-0 [&_svg]:icon-stroke',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {busy ? <LoaderCircle aria-hidden className='motion-safe:animate-spin' /> : icon}
      {children}
      {trailingIcon}
    </button>
  );
}
