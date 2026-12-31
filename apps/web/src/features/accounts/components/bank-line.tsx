import {type ReactNode, useRef, useState} from 'react';

import {useMeasured} from '@/components/core/use-measured';
import {cn} from '@/utils/cn';

const ROOM = {
  whole: 'min-h-[calc(var(--spacing-row)-var(--spacing)*3)]',
  aboveOnly: 'pt-line-in-row',
};

export function BankLine({
  children,
  action,
  'data-testid': testId,
}: {
  children: ReactNode;
  action?: ReactNode;
  'data-testid'?: string;
}) {
  const words = useRef<HTMLSpanElement>(null);
  const [isActionBelow, setActionBelow] = useState(false);
  useMeasured(
    words,
    action ? 'action' : null,
    (element) => [element.parentElement!],
    (element) => {
      const below = element.nextElementSibling;
      const {bottom} = element.getBoundingClientRect();
      setActionBelow(below !== null && below.getBoundingClientRect().top > bottom - 1);
    },
  );
  return (
    <div
      className='flex min-h-row flex-wrap items-center gap-x-row-gap py-1.5 pl-(--past-mark) [--past-mark:calc(var(--spacing-mark)+var(--spacing-row-gap))]'
      data-testid={testId}
    >
      <span
        ref={words}
        className={cn(
          '-ml-(--past-mark) flex min-w-0 flex-[1_1_calc(50%+var(--past-mark)/2)] flex-col justify-center gap-1.5 font-text text-detail',
          action && isActionBelow ? ROOM.aboveOnly : ROOM.whole,
        )}
      >
        {children}
      </span>
      {action && (
        <span className="-ml-(--past-mark) flex min-w-0 *:max-w-full *:shrink-0 before:w-(--past-mark) before:content-['']">
          {action}
        </span>
      )}
    </div>
  );
}
