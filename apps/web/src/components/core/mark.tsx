import type {CSSProperties, ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type MarkProps = ComponentProps<'span'> & {
  icon: ReactNode;
  /** A colour value (`var(--color-…)`) that tints the mark; without one the mark is neutral. */
  tone?: string;
};

export function Mark({icon, tone, className, style, ...props}: MarkProps) {
  return (
    <span
      aria-hidden
      style={tone ? ({...style, '--tone': tone} as CSSProperties) : style}
      className={cn(
        'grid size-mark shrink-0 place-items-center rounded-full [&_svg]:size-[51%] [&_svg]:icon-stroke',
        tone
          ? 'bg-[color-mix(in_srgb,var(--tone)_12%,var(--color-paper))] text-[color-mix(in_srgb,var(--tone)_70%,var(--color-ink))]'
          : 'bg-surface text-ink-soft',
        className,
      )}
      {...props}
    >
      {icon}
    </span>
  );
}
