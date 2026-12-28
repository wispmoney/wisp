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
  older: 'size-portfolio-mark',
} as const;

export type MarkSize = keyof typeof SIZES;

type MarkProps = Omit<ComponentProps<'span'>, 'children'> & {
  tone?: `var(--color-${string})`;
  size?: MarkSize;
} & (
    {icon: ReactNode; solid?: boolean; letter?: never} | {letter: string; solid: true; icon?: never}
  );

export function Mark({
  icon,
  letter,
  tone,
  solid = false,
  size = 'row',
  className,
  style,
  ...props
}: MarkProps) {
  return (
    <span
      aria-hidden
      data-letter={letter}
      style={tone ? ({...style, '--tone': tone} as CSSProperties) : style}
      className={cn(
        'grid shrink-0 place-items-center rounded-full',
        size === 'cell'
          ? '[&_svg]:size-cell-glyph [&_svg]:icon-stroke-small'
          : '[&_svg]:size-[51%] [&_svg]:icon-stroke',
        SIZES[size],
        solid && 'mark-solid',
        !solid && (tone ? 'mark-tone' : 'bg-surface text-ink-soft'),
        letter && 'mark-letter',
        className,
      )}
      {...props}
    >
      {icon}
    </span>
  );
}

export function MarkColumn({className, ...props}: ComponentProps<'span'>) {
  return <span className={cn('grid w-mark shrink-0 place-items-center', className)} {...props} />;
}

export function MarkBone({size}: {size: MarkSize}) {
  return (
    <span
      aria-hidden
      className={cn(
        'block shrink-0 outline-shape rounded-full bg-bone motion-safe:animate-breathe',
        SIZES[size],
      )}
    />
  );
}

export function LogoMark({
  src,
  size = 'row',
  onError,
  ...props
}: Omit<ComponentProps<'span'>, 'children' | 'className' | 'onError'> & {
  src: string;
  size?: MarkSize;
  onError?: () => void;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'logo-ring block shrink-0 overflow-hidden rounded-full bg-logo-plate',
        SIZES[size],
      )}
      {...props}
    >
      <img src={src} alt='' loading='lazy' className='size-full object-cover' onError={onError} />
    </span>
  );
}
