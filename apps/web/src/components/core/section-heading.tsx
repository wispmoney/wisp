import type {ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

const HEADING =
  'pt-heading-top font-display text-heading text-balance wrap-anywhere text-ink outline-none';

type SectionHeadingProps = {
  title: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  id?: string;
};

export function SectionHeading({title, note, action, id}: SectionHeadingProps) {
  const heading = (
    <h2 id={id} className={cn('my-1.5 min-w-0', HEADING)}>
      {title}
    </h2>
  );
  return (
    <div className='flex min-h-11.5 items-center justify-between gap-2.5 font-text'>
      {note ? (
        <div className='flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2.5'>
          <div className='flex min-h-11.5 min-w-0 items-center'>{heading}</div>
          <div className='ml-auto min-w-0 text-right text-link text-ink-quiet'>{note}</div>
        </div>
      ) : (
        heading
      )}
      {action && <span className='-mr-0.75 shrink-0'>{action}</span>}
    </div>
  );
}

export function MessageHeading({title, ref}: {title: string; ref?: Ref<HTMLHeadingElement>}) {
  return (
    <h2 ref={ref} tabIndex={ref ? -1 : undefined} className={HEADING}>
      {title}
    </h2>
  );
}
