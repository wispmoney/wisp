import type {ReactNode} from 'react';

import {FailedLineRoom} from '@/components/core/failed-load';
import {cn} from '@/utils/cn';

type ListMetaProps = {
  failed: string;
  longest?: string;
  action?: ReactNode;
  inactive?: boolean;
  children: ReactNode;
};

export function ListMeta({failed, longest, action, inactive = false, children}: ListMetaProps) {
  return (
    <div
      inert={inactive || undefined}
      data-testid='list-meta'
      className={cn(
        '@container min-h-meta font-text text-meta text-ink-quiet [&_:is(a,button)]:scroll-mt-(--group-top)',
        inactive && '[&_button]:opacity-80',
      )}
    >
      <div
        className={cn(
          'grid min-h-meta items-center gap-x-3',
          action && '@max-list-meta:pb-px @min-list-meta:grid-cols-[minmax(0,1fr)_auto]',
        )}
      >
        <div className='grid grid-cols-1 items-center *:col-start-1 *:row-start-1'>
          <FailedLineRoom title={failed} />
          {longest && (
            <span
              aria-hidden
              data-words={longest}
              className='invisible py-2 after:content-[attr(data-words)]'
            />
          )}
          {children}
        </div>
        {action}
      </div>
    </div>
  );
}
