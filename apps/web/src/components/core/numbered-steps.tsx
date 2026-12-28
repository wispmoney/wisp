import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export type NumberedStep = {id: string; title: ReactNode; body?: ReactNode};

type NumberedStepsProps = {label?: string; steps: readonly (string | NumberedStep)[]};

export function NumberedSteps({label, steps}: NumberedStepsProps) {
  const all = steps.map((step) => (typeof step === 'string' ? {id: step, title: step} : step));
  const haveBodies = all.some(({body}) => body !== undefined);
  return (
    // Safari: a list without markers loses its list role unless the role is set.
    <ol role='list' aria-label={label} className='pb-1.5'>
      {all.map(({id, title, body}, index) => (
        <li
          key={id}
          className={cn(
            'flex gap-3 font-text text-copy text-ink first:pt-0',
            haveBodies ? 'py-2.5' : 'py-1.75',
          )}
        >
          {all.length > 1 && (
            <span
              aria-hidden
              className='grid size-7 shrink-0 place-items-center rounded-full bg-tint text-detail font-semibold text-action tabular-nums'
            >
              {index + 1}
            </span>
          )}
          {body === undefined ? (
            <span className='min-w-0 flex-1 pt-0.75 text-balance wrap-anywhere'>{title}</span>
          ) : (
            <div className='min-w-0 flex-1'>
              <h3 className='pt-0.75 text-balance wrap-anywhere'>{title}</h3>
              <div className='pt-2 text-balance'>{body}</div>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
