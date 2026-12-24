import {type ReactNode, useId} from 'react';

import {cn} from '@/utils/cn';

import {FailingLine, type FailureInPlace} from './gives-way';

type WrongField = {'aria-invalid'?: true; 'aria-describedby'?: string};

type FieldPairProps = {
  holds: 'dates' | 'amounts';
  hint?: ReactNode;
  failure?: FailureInPlace;
  children: (wrongField: WrongField) => ReactNode;
};

export function FieldPair({holds, hint, failure, children}: FieldPairProps) {
  const lineId = useId();
  const failed = failure?.text !== undefined;
  return (
    <div className='flex flex-col gap-3'>
      <div
        className={cn(
          'grid gap-x-2.25 gap-y-3',
          holds === 'dates' ? 'two-of-date-room' : 'two-of-amount-room',
        )}
      >
        {children(failed ? {'aria-invalid': true, 'aria-describedby': lineId} : {})}
      </div>
      {failure && (
        <p className='font-text text-detail text-ink-quiet'>
          <FailingLine failure={failure} id={lineId}>
            <span aria-hidden={failed || undefined}>{hint}</span>
          </FailingLine>
        </p>
      )}
    </div>
  );
}
