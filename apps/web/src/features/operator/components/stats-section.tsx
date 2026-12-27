import {type ReactNode, useEffect, useRef, useState} from 'react';

import {TableBones} from '@/components/core/data-table';
import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {SectionHeading} from '@/components/core/section-heading';
import type {Failure} from '@/hooks/use-held-failure';

import {type SectionPart, knownRoom, rememberRoom} from '../utils/section-rooms';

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
      <div className='max-w-[70ch] text-meta text-balance text-ink-quiet'>{description}</div>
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

function SectionRoom({part, children}: {part: SectionPart; children: ReactNode}) {
  const [height] = useState(() => knownRoom(part));
  return (
    <div style={{height}} className='flex flex-col gap-4 overflow-clip'>
      {children}
    </div>
  );
}

function MeasuredContent({part, children}: {part: SectionPart; children: ReactNode}) {
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => rememberRoom(part, content.current!.getBoundingClientRect().height), [part]);
  return (
    <div ref={content} className='flex flex-col gap-4'>
      {children}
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

type Missing = Failure | {waits: string};
const keyOf = (missing: Missing | undefined) =>
  missing && ('waits' in missing ? missing.waits : missing.error);

export function SectionContent({
  title,
  missing,
  room,
  children,
}: {
  title: string;
  missing: Missing | undefined;
  room: ReactNode;
  children: ReactNode;
}) {
  const [last, setLast] = useState(missing);
  if (missing && keyOf(missing) !== keyOf(last)) setLast(missing);
  const instead = (of: Missing) =>
    'waits' in of ? <Empty>{of.waits}</Empty> : <FailedLoad title={title} failure={of} />;
  const kept = missing ? [room] : last && [room, instead(last)];
  return <HoldRoom room={kept ?? []}>{missing ? instead(missing) : children}</HoldRoom>;
}

export function ReadSection<T>({
  part,
  read: {data, failure},
  place,
  what,
  description,
  bones,
  waits,
  children,
  ...words
}: Omit<StatsSectionProps, 'children' | 'isRead'> & {
  part: SectionPart;
  read: SectionRead<T>;
  place: SectionPlace;
  what: string;
  bones: ReactNode;
  waits?: {waits: string};
  children: (data: T) => ReactNode;
}) {
  const isLoaded = place === 'open' && data !== undefined;
  const missing = place === 'open' && !isLoaded ? (failure ?? waits) : undefined;
  const room = <SectionRoom part={part}>{bones}</SectionRoom>;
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
      <SectionContent title={`Couldn't load ${what}`} missing={missing} room={room}>
        {isLoaded ? <MeasuredContent part={part}>{children(data)}</MeasuredContent> : room}
      </SectionContent>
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
        <p className='max-w-[70ch] text-detail text-balance text-ink-quiet'>{description}</p>
      )}
      {children}
    </section>
  );
}

export function PartBones({title, description}: {title: string; description?: string}) {
  return (
    <div className='flex flex-col gap-1'>
      <HoldRoom
        room={[
          <Part key='words' title={title} description={description}>
            {null}
          </Part>,
        ]}
      >
        <WordBone className='mt-2 w-40 text-row' />
      </HoldRoom>
      <TableBones count={2} />
    </div>
  );
}
