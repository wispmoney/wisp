import type {ReactNode} from 'react';

import {LineWords} from './line-words';

export function BankLine({
  icon,
  children,
  action,
  'data-testid': testId,
}: {
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <div
      className='flex min-h-row flex-wrap items-center gap-x-row-gap py-1.5'
      data-testid={testId}
    >
      <span className='min-w-0 flex-[1_1_calc(var(--spacing-title-room)+var(--spacing-mark))]'>
        <LineWords icon={icon} underMarks>
          {children}
        </LineWords>
      </span>
      {action && <span className='ml-auto flex'>{action}</span>}
    </div>
  );
}
