import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function WidestLabel({
  labels,
  icon,
  holdsHeight = false,
  wraps = false,
  className,
  children,
}: {
  labels: string[];
  icon?: ReactNode;
  holdsHeight?: boolean;
  wraps?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const beside = icon !== undefined && 'flex items-center gap-link-gap';
  return (
    <span
      className={cn(
        'grid *:col-start-1 *:row-start-1',
        (holdsHeight || wraps) && 'items-center',
        wraps && 'w-0 min-w-full leading-tight',
        className,
      )}
    >
      {labels.map((label) => (
        <span
          key={label}
          aria-hidden
          data-label={label}
          className={cn(
            'invisible after:content-[attr(data-label)]',
            !(holdsHeight || wraps) && 'h-0',
            beside,
          )}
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
