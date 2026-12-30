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
      className='flex min-h-row flex-wrap items-center gap-x-row-gap py-1.5 pl-(--past-mark) [--past-mark:calc(var(--spacing-mark)+var(--spacing-row-gap))]'
      data-testid={testId}
    >
      <span className='-ml-(--past-mark) flex min-h-[calc(var(--spacing-row)-var(--spacing)*3)] min-w-0 flex-[1_1_calc(50%+var(--past-mark)/2)] items-center'>
        <LineWords icon={icon} underMarks>
          {children}
        </LineWords>
      </span>
      {action && (
        <span className="-ml-(--past-mark) flex min-w-0 *:max-w-full *:shrink-0 before:w-(--past-mark) before:content-['']">
          {action}
        </span>
      )}
    </div>
  );
}
