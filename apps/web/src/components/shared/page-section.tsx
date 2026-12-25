import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {Bone, TextBone} from './loading';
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

export function SectionRows({children}: {children: ReactNode}) {
  return <ul className='grid grid-cols-1 pt-1 @xl:grid-cols-2 @xl:gap-x-10'>{children}</ul>;
}

export function StillSection({title, count}: {title: string; count: number}) {
  if (count === 0) return null;
  return (
    <PageSection title={title}>
      <div className='overflow-hidden opacity-60 [&_*]:animate-none!'>
        <SectionRows>
          {Array.from({length: count}, (_, index) => (
            <li
              key={index}
              aria-hidden='true'
              className='grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2'
            >
              <Bone className='size-9 rounded-full' />
              <span className='min-w-0'>
                <span className='block text-body'>
                  <TextBone className={index % 3 === 1 ? 'w-[11em]' : 'w-[8em]'} />
                </span>
                <span className='block text-body-small'>
                  <TextBone className='w-[6em]' />
                </span>
              </span>
              <span className='text-body'>
                <TextBone className='w-[4em]' />
              </span>
            </li>
          ))}
        </SectionRows>
      </div>
    </PageSection>
  );
}
