import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function LineWords({
  icon,
  children,
  underMarks = false,
}: {
  icon: ReactNode;
  children: ReactNode;
  underMarks?: boolean;
}) {
  return (
    <span
      className={cn(
        'flex min-w-0 items-center font-text text-detail text-ink-quiet',
        underMarks ? 'gap-row-gap' : 'gap-2',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid shrink-0 place-items-center [&_svg]:size-4.5 [&_svg]:icon-stroke',
          underMarks && 'w-mark',
        )}
      >
        {icon}
      </span>
      <span className='min-w-0 flex-1 text-pretty wrap-anywhere'>{children}</span>
    </span>
  );
}
