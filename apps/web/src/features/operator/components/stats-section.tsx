import type {ReactNode} from 'react';

import {TableBones} from '@/components/core/data-table';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {SectionHeading} from '@/components/core/section-heading';
import type {Failure} from '@/hooks/use-held-failure';

export type SectionRead<T> = {data: T | undefined; failure: Failure | undefined};

export type SectionPlace = 'later' | 'next' | 'open';

type StatsSectionProps = {
  title: string;
  description: ReactNode;
  children: ReactNode;
};

export function StatsSection({title, description, children}: StatsSectionProps) {
  return (
    <section aria-label={title} className='pt-7 font-text'>
      <SectionHeading title={title} />
      <p className='max-w-[70ch] text-meta text-pretty text-ink-quiet'>{description}</p>
      <div className='flex flex-col gap-4 pt-3'>{children}</div>
    </section>
  );
}

function LaterSection({children}: {children: ReactNode}) {
  return (
    <div aria-hidden className='pt-7 font-text'>
      <div className='flex min-h-11.5 items-center'>
        <WordBone className='w-48 text-heading' />
      </div>
      <WordBone className='w-64 text-meta' />
      <div className='pt-3'>{children}</div>
    </div>
  );
}

export function ReadSection<T>({
  read: {data, failure},
  place,
  failedTitle,
  bones = <TableBones count={4} />,
  children,
  ...words
}: Omit<StatsSectionProps, 'children'> & {
  read: SectionRead<T>;
  place: SectionPlace;
  failedTitle: string;
  bones?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (place === 'later') return <LaterSection>{bones}</LaterSection>;
  const content = () => {
    if (place === 'next') return bones;
    if (data !== undefined) return children(data);
    return failure ? <FailedLoad title={failedTitle} failure={failure} /> : bones;
  };
  return <StatsSection {...words}>{content()}</StatsSection>;
}

export function Empty({children}: {children: ReactNode}) {
  return <p className='text-meta text-ink-quiet'>{children}</p>;
}

export function Part({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className='flex flex-col gap-1 pt-2'>
      <h3 className='text-row text-ink'>{title}</h3>
      {description && (
        <p className='max-w-[70ch] text-detail text-pretty text-ink-quiet'>{description}</p>
      )}
      {children}
    </section>
  );
}
