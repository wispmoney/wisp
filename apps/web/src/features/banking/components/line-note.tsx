import type {ReactNode} from 'react';

export const LineNote = ({children}: {children: ReactNode}) => (
  <p className='min-h-control content-center py-2 font-text text-control text-pretty wrap-anywhere text-ink-quiet'>
    {children}
  </p>
);
