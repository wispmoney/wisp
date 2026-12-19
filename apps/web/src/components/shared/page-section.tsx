import {Link, type LinkProps} from '@tanstack/react-router';
import type {ReactNode, Ref} from 'react';

import {Button} from '@/components/ui/button';
import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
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

export function SectionLink({children, ...link}: Pick<LinkProps, 'to'> & {children: ReactNode}) {
  return (
    <Button asChild variant='quiet' size='heading'>
      <Link {...link}>{children}</Link>
    </Button>
  );
}

export function SectionRows({
  children,
  ref,
  className,
}: {
  children: ReactNode;
  ref?: Ref<HTMLUListElement>;
  className?: string;
}) {
  return (
    <ul ref={ref} className={cn('grid grid-cols-1 pt-1 @xl:grid-cols-2 @xl:gap-x-10', className)}>
      {children}
    </ul>
  );
}

export function SectionSkeleton({
  title,
  count,
  height,
  still = false,
  marks = false,
  aside,
}: {
  title: string;
  count: number;
  height?: number;
  still?: boolean;
  marks?: boolean;
  aside?: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <PageSection title={title} aside={aside}>
      <div
        aria-busy={!still || undefined}
        style={height ? {height} : undefined}
        className={cn('overflow-hidden', still && 'opacity-60 [&_*]:animate-none!')}
      >
        {!still && <LoadingLabel>{`Loading ${title.toLowerCase()}`}</LoadingLabel>}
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
              {marks ? (
                <Bone className='size-4' />
              ) : (
                <span className='text-body'>
                  <TextBone className='w-[4em]' />
                </span>
              )}
            </li>
          ))}
        </SectionRows>
      </div>
    </PageSection>
  );
}
