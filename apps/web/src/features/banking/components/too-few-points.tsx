import type {ReactNode} from 'react';

export const TooFewPoints = ({children}: {children: ReactNode}) => (
  <p className='py-2 font-text text-control text-pretty text-ink-quiet'>{children}</p>
);
