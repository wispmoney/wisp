import {type ReactNode, useEffect, useRef, useState} from 'react';

import {TableBones} from '@/components/core/data-table';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {SectionHeading} from '@/components/core/section-heading';
import type {Failure} from '@/hooks/use-held-failure';

import {type SectionPart, rememberRoom, roomOf} from '../utils/section-rooms';

export type SectionRead<T> = {data: T | undefined; failure: Failure | undefined};
export type SectionPlace = 'later' | 'next' | 'open';

type StatsSectionProps = {
  title: string;
  description: ReactNode;
  isRead: boolean;
  children: ReactNode;
};

export function StatsSection({title, description, isRead, children}: StatsSectionProps) {
  return (
    <section
      aria-label={title}
      aria-busy={!isRead || undefined}
      data-read={isRead ? '' : undefined}
      className='pt-7 font-text'
    >
      <SectionHeading title={title} />
      <div className='max-w-[70ch] text-meta text-pretty text-ink-quiet'>{description}</div>
      <div className='flex flex-col gap-4 pt-3'>{children}</div>
    </section>
  );
}

export function LaterSection({children}: {children: ReactNode}) {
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

function KeptRoom({
  part,
  isLoaded,
  children,
}: {
  part: SectionPart;
  isLoaded: boolean;
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const [room] = useState(() => roomOf(part));
  useEffect(() => {
    if (isLoaded) rememberRoom(part, content.current!.getBoundingClientRect().height);
  }, [part, isLoaded]);
  return (
    <div style={{minHeight: room}}>
      <div ref={content} className='flex flex-col gap-4'>
        {children}
      </div>
    </div>
  );
}

const NO_FAILURE: Failure = {error: null, retry: () => undefined};

export function StaleLine({
  title,
  failure,
  children,
}: {
  title: string;
  failure: Failure | undefined;
  children: ReactNode;
}) {
  const line = (of: Failure) => <FailedLoad size='line' isInRow title={title} failure={of} />;
  return (
    <HoldRoom room={[failure ? children : line(NO_FAILURE)]}>
      {failure ? line(failure) : children}
    </HoldRoom>
  );
}

export function ReadSection<T>({
  part,
  read: {data, failure},
  place,
  what,
  description,
  bones = <TableBones count={4} />,
  children,
  ...words
}: Omit<StatsSectionProps, 'children' | 'isRead'> & {
  part: SectionPart;
  read: SectionRead<T>;
  place: SectionPlace;
  what: string;
  bones?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const isLoaded = place === 'open' && data !== undefined;
  const content = () => {
    if (isLoaded) return children(data);
    if (place !== 'open') return bones;
    if (!failure) return <Empty>Loads with the chart above.</Empty>;
    return <FailedLoad title={`Couldn't load ${what}`} failure={failure} />;
  };
  const room = (
    <KeptRoom part={part} isLoaded={isLoaded}>
      {content()}
    </KeptRoom>
  );
  if (place === 'later') return <LaterSection>{room}</LaterSection>;
  return (
    <StatsSection
      {...words}
      isRead={place === 'open'}
      description={
        <StaleLine title={`Couldn't update ${what}`} failure={isLoaded ? failure : undefined}>
          {description}
        </StaleLine>
      }
    >
      {room}
    </StatsSection>
  );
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
