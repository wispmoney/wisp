import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

const TONES = {
  action: 'bg-tint text-action',
  neutral: 'bg-surface text-ink-soft',
  solid: 'bg-action text-on-action',
} as const;

const SIZES = {
  default: 'px-2 py-0.5 text-control wrap-anywhere',
  count: 'h-4.5 min-w-4.5 justify-center px-1 text-count',
} as const;

type BadgeProps = ComponentProps<'span'> & {
  tone?: keyof typeof TONES;
  size?: keyof typeof SIZES;
};

export function Badge({tone = 'action', size = 'default', className, ...props}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full font-text tabular-nums',
        SIZES[size],
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
