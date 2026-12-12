import {Link, type LinkProps} from '@tanstack/react-router';
import type {ReactNode, Ref} from 'react';

import {Button} from '@/components/ui/button';
import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
import {cn} from '@/utils/cn';

import {SECTION_HEADING} from './section-heading';

/** A titled part of a page that sits on the page itself, without a card. */
export function PageSection({
  title,
  aside,
  wrap = false,
  children,
}: {
  title: string;
  /** A count, a `SectionLink` or a toggle at the heading's end. */
  aside?: ReactNode;
  /** Puts an aside too wide for the heading's line under the title. */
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

/** A heading's way to the full list. */
export function SectionLink({children, ...link}: Pick<LinkProps, 'to'> & {children: ReactNode}) {
  return (
    <Button asChild variant='quiet' size='heading'>
      <Link {...link}>{children}</Link>
    </Button>
  );
}

/** Rows that flow into two columns where there is room, so a section never has more than half a row empty. */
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

/** The rows of a section still loading, in the loaded rows' size. */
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
  /** The loaded rows' height when they can wrap, in px. */
  height?: number;
  /** Faded and motionless, for a wait of minutes. */
  still?: boolean;
  /** The loaded rows end in a mark, not an amount. */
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
