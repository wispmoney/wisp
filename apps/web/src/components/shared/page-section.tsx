import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {SECTION_HEADING} from './section-heading';

export function PageSection({
  title,
  aside,
  wrap = false,
  children,
}: {
  title: string;
  aside?: ReactNode;
  wrap?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className='@container'>
      <div className={cn(SECTION_HEADING, wrap && 'flex-wrap items-center')}>
        <h2 className='min-w-0 font-medium wrap-break-word'>{title}</h2>
        {aside !== undefined && (
          <span className={wrap ? undefined : 'shrink-0 numeric'}>{aside}</span>
        )}
      </div>
      {children}
    </section>
  );
}
