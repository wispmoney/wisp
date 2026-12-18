import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

type CardProps = Omit<ComponentProps<'section'>, 'title'> & {
  title: ReactNode;
  detail?: ReactNode;
  /** The one thing this card lets you do, usually a text `Button`. */
  action?: ReactNode;
};

export function Card({title, detail, action, className, ...props}: CardProps) {
  return (
    <section
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 rounded-input bg-surface py-2 pr-4 pl-4 font-text',
        className,
      )}
      {...props}
    >
      <div className='min-w-0 flex-1 py-2'>
        <h3 className='text-row [overflow-wrap:anywhere] text-ink'>{title}</h3>
        {detail && (
          <p className='mt-1 text-detail [overflow-wrap:anywhere] text-ink-quiet'>{detail}</p>
        )}
      </div>
      {action}
    </section>
  );
}
