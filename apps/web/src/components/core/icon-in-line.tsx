import type {ReactNode} from 'react';

export const IconInLine = ({children}: {children: ReactNode}) =>
  children ? <span className='icon-line'>{children}</span> : null;
