import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function WidestLabel({
  labels,
  icon,
  className,
  children,
}: {
  labels: string[];
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const beside = icon !== undefined && 'flex items-center gap-link-gap';
  return (
    <span className={cn('grid *:col-start-1 *:row-start-1', className)}>
      {labels.map((label) => (
        <span
          key={label}
          aria-hidden
          data-label={label}
          className={cn('invisible h-0 after:content-[attr(data-label)]', beside)}
        >
          {icon}
        </span>
      ))}
      <span className={cn(beside)}>
        {icon}
        {children}
      </span>
    </span>
  );
}
