import type {CSSProperties, ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

const SIZES = {
  row: 'size-mark',
  choice: 'size-choice-mark',
  cell: 'size-cell-mark',
  bank: 'size-bank-mark',
  effect: 'size-effect-mark',
  preview: 'size-preview-mark',
  target: 'size-target-mark',
  identity: 'size-identity-mark wide:size-identity-mark-wide',
  way: 'size-way-mark',
} as const;

type MarkProps = ComponentProps<'span'> & {
  icon: ReactNode;
  tone?: `var(--color-${string})`;
  size?: keyof typeof SIZES;
};

export function Mark({icon, tone, size = 'row', className, style, ...props}: MarkProps) {
  return (
    <span
      aria-hidden
      style={tone ? ({...style, '--tone': tone} as CSSProperties) : style}
      className={cn(
        'grid shrink-0 place-items-center rounded-full',
        size === 'cell'
          ? '[&_svg]:size-cell-glyph [&_svg]:icon-stroke-small'
          : '[&_svg]:size-[51%] [&_svg]:icon-stroke',
        SIZES[size],
        tone ? 'mark-tone' : 'bg-surface text-ink-soft',
        className,
      )}
      {...props}
    >
      {icon}
    </span>
  );
}
