import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export type NumberedStep = {id: string; title: ReactNode; body?: ReactNode};

const LOOKS = {
  list: {step: 'gap-3 text-copy', count: 'size-7 text-detail'},
  reading: {step: 'gap-4', count: 'size-9 text-control'},
} as const;

type NumberedStepsProps = {
  label?: string;
  look?: keyof typeof LOOKS;
  steps: readonly (string | NumberedStep)[];
};

export function NumberedSteps({label, look = 'list', steps}: NumberedStepsProps) {
  const all = steps.map((step) => (typeof step === 'string' ? {id: step, title: step} : step));
  const haveBodies = all.some(({body}) => body !== undefined);
  return (
    // Safari: a list without markers loses its list role unless the role is set.
    <ol role='list' aria-label={label} className='pb-1.5'>
      {all.map(({id, title, body}, index) => (
        <li
          key={id}
          className={cn(
            'flex font-text text-ink first:pt-0',
            LOOKS[look].step,
            haveBodies ? 'py-2.5' : 'py-1.75',
          )}
        >
          {all.length > 1 && (
            <span
              aria-hidden
              className={cn(
                'grid shrink-0 place-items-center rounded-full bg-tint font-semibold text-action tabular-nums',
                LOOKS[look].count,
              )}
            >
              {index + 1}
            </span>
          )}
          {body === undefined ? (
            <span className='min-w-0 flex-1 pt-0.75 text-pretty wrap-anywhere'>{title}</span>
          ) : (
            <div className='min-w-0 flex-1'>
              <h3 className='pt-0.75 text-balance wrap-anywhere'>{title}</h3>
              <div className='pt-2 text-pretty'>{body}</div>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
