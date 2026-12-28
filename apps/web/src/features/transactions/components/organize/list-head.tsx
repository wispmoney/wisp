import type {ReactNode} from 'react';

export const ListHead = ({children, action}: {children: ReactNode; action?: ReactNode}) => (
  <div className='flex min-h-touch flex-wrap items-center justify-between gap-x-3 font-text text-detail text-ink-quiet'>
    <span className='min-w-0'>{children}</span>
    {action}
  </div>
);
