import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

type RowListProps = {
  label?: string;
  columns?: 1 | 2;
  ref?: Ref<HTMLUListElement>;
  children: ReactNode;
};

export function RowList({label, columns = 1, ref, children}: RowListProps) {
  return (
    <div className='@container'>
      <ul
        ref={ref}
        aria-label={label}
        className={cn('grid grid-cols-1', columns === 2 && '@xl:grid-cols-2 @xl:gap-x-10')}
      >
        {children}
      </ul>
    </div>
  );
}
