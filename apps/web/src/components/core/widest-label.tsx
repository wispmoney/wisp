import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function WidestLabel({
  labels,
  className,
  children,
}: {
  labels: string[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn('grid *:col-start-1 *:row-start-1', className)}>
      {labels.map((label) => (
        <span
          key={label}
          aria-hidden
          data-label={label}
          className='invisible h-0 before:content-[attr(data-label)]'
        />
      ))}
      <span>{children}</span>
    </span>
  );
}
