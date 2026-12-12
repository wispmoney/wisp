import type {ComponentProps, ReactNode, Ref} from 'react';

import {cn} from '@/utils/cn';

/** Numbered steps between hairlines: `Step` inside. */
export function Steps({className, ...props}: ComponentProps<'ol'>) {
  return (
    <ol
      className={cn('divide-y divide-border/60 border-y border-border/60', className)}
      {...props}
    />
  );
}

export function Step({
  number,
  title,
  titleRef,
  children,
}: {
  number: number;
  title: string;
  /** Lets a form move focus to the step. */
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <li className='grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-4'>
      <span
        aria-hidden='true'
        className='grid size-6 place-items-center rounded-full bg-muted numeric text-label'
      >
        {number}
      </span>
      <div className='min-w-0 text-body-small text-muted-foreground'>
        <h3
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className='mb-1 text-body font-medium text-foreground outline-none'
        >
          {title}
        </h3>
        {children}
      </div>
    </li>
  );
}
