import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

const TONES = {
  action: 'bg-tint text-action',
  neutral: 'bg-surface text-ink-soft',
} as const;

type BadgeProps = ComponentProps<'span'> & {tone?: keyof typeof TONES};

export function Badge({tone = 'action', className, ...props}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full px-2 py-0.5 font-text text-control [overflow-wrap:anywhere] tabular-nums',
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
