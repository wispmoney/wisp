import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

const HEADING = 'pt-heading-top font-display text-heading text-balance text-ink outline-none';

const LINE = 'flex min-h-11.5 items-center';

type SectionHeadingProps = {
  title: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  id?: string;
};

export function SectionHeading({title, note, action, id}: SectionHeadingProps) {
  const heading = (
    <div className={cn('max-w-full min-w-0', LINE)}>
      <h2 id={id} className={cn('my-1.5 min-w-0 wrap-break-word', HEADING)}>
        {title}
      </h2>
    </div>
  );
  return (
    <div className='flex flex-wrap items-start justify-between gap-x-2.5 font-text'>
      {note ? (
        <div className='flex max-w-full flex-1 flex-wrap items-center justify-between gap-x-2.5'>
          {heading}
          <div className='ml-auto min-w-0 text-right text-link text-ink-quiet'>{note}</div>
        </div>
      ) : (
        heading
      )}
      {action && <span className={cn('-mr-0.75 max-w-full shrink-0', LINE)}>{action}</span>}
    </div>
  );
}

export function MessageHeading({title, ref}: {title: string; ref?: Ref<HTMLHeadingElement>}) {
  return (
    <h2 ref={ref} tabIndex={ref ? -1 : undefined} className={cn('wrap-anywhere', HEADING)}>
      {title}
    </h2>
  );
}
