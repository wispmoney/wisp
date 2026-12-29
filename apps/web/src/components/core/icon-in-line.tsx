import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export const IconInLine = ({className, children}: {className?: string; children: ReactNode}) =>
  children ? <span className={cn('icon-line', className)}>{children}</span> : null;
