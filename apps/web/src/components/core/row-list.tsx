import type {ReactNode, Ref} from 'react';

import {LIST_COLUMNS} from './row-columns';

type RowListProps = {
  label?: string;
  columns?: keyof typeof LIST_COLUMNS;
  ref?: Ref<HTMLUListElement>;
  children: ReactNode;
};

export function RowList({label, columns = 1, ref, children}: RowListProps) {
  return (
    <div className='@container'>
      <ul ref={ref} aria-label={label} className={LIST_COLUMNS[columns]}>
        {children}
      </ul>
    </div>
  );
}
