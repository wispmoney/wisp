import {LoaderCircle} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const VARIANTS = {
  primary: cn(
    'flex min-h-input w-full justify-center gap-2.5 rounded-action bg-action px-4 text-button text-on-action',
    'hover:brightness-93 disabled:opacity-50',
  ),
  soft: cn(
    'min-h-control gap-1.5 rounded-action bg-surface px-3.25 text-control text-ink',
    'wide:gap-2.25 wide:border wide:border-rule wide:bg-paper wide:hover:text-action',
    'disabled:opacity-50',
  ),
  text: cn(
    'min-h-link gap-1 text-link text-action wide:gap-1.5',
    'underline-offset-3 hover:underline disabled:text-ink-quiet',
  ),
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

type ButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  variant?: ButtonVariant;
  icon?: ReactNode;
  /** Waiting for the result of this press: shows progress, stays focusable and ignores presses. */
  busy?: boolean;
  children: ReactNode;
};

export function Button({
  variant = 'primary',
  icon,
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
      onClick={busy ? undefined : onClick}
      className={cn(
        'inline-flex items-center font-text transition-[background-color,color,transform,filter] duration-press',
        'focus-visible:focus-outline enabled:active:scale-97 [&_svg]:shrink-0 [&_svg]:icon-stroke',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {busy ? <LoaderCircle aria-hidden className='size-4.5 motion-safe:animate-spin' /> : icon}
      {children}
    </button>
  );
}
