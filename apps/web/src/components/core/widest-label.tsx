import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function WidestLabel({
  labels,
  icon,
  inLines = false,
  holdsHeight = inLines,
  className,
  children,
}: {
  labels: string[];
  icon?: ReactNode;
  inLines?: boolean;
  holdsHeight?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const beside = icon !== undefined && 'flex items-center gap-link-gap';
  return (
    <span
      className={cn(
        'grid *:col-start-1 *:row-start-1',
        holdsHeight && 'items-center',
        inLines && 'leading-control-line whitespace-pre-line',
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
            !holdsHeight && 'h-0',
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
