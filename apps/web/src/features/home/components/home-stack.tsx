import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function HomeStack({
  startsWithText = false,
  sweeps = false,
  children,
}: {
  startsWithText?: boolean;
  sweeps?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-sweeps={sweeps || undefined}
      className={cn('flex flex-col gap-8', startsWithText && 'max-wide:pt-8')}
    >
      {children}
    </div>
  );
}
