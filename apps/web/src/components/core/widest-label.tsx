import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function WidestLabel({
  labels,
  holdsHeight = false,
  className,
  children,
}: {
  labels: string[];
  holdsHeight?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn('grid *:col-start-1 *:row-start-1', holdsHeight && 'items-center', className)}
    >
      {labels.map((label) => (
        <span
          key={label}
          aria-hidden
          data-label={label}
          className={cn('invisible before:content-[attr(data-label)]', !holdsHeight && 'h-0')}
        />
      ))}
      <span>{children}</span>
    </span>
  );
}
