import type {CSSProperties, ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type MarkProps = ComponentProps<'span'> & {
  icon: ReactNode;
  tone?: `var(--color-${string})`;
  size?: 'row' | 'choice';
};

export function Mark({icon, tone, size = 'row', className, style, ...props}: MarkProps) {
  return (
    <span
      aria-hidden
      style={tone ? ({...style, '--tone': tone} as CSSProperties) : style}
      className={cn(
        'grid shrink-0 place-items-center rounded-full [&_svg]:size-[51%] [&_svg]:icon-stroke',
        size === 'row' ? 'size-mark' : 'size-choice-mark',
        tone ? 'mark-tone' : 'bg-surface text-ink-soft',
        className,
      )}
      {...props}
    >
      {icon}
    </span>
  );
}
