import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

const TONES = {attention: 'bg-attention', negative: 'bg-negative'} as const;

type UrgentDotProps = ComponentProps<'i'> & {tone: keyof typeof TONES};

export function UrgentDot({tone, className, ...props}: UrgentDotProps) {
  return (
    <i
      aria-hidden
      className={cn(
        'block size-urgent-dot shrink-0 rounded-full ring-2 ring-paper',
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
