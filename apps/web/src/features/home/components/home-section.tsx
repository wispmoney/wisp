import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {HoldRoom} from '@/components/core/hold-room';
import {LoadingLabel} from '@/components/shared/loading';
import type {Failure} from '@/hooks/use-held-failure';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-names';
import {SectionRowBones} from './home-bones';
import {SectionTop, type SectionTopProps} from './section-top';

type SectionProps = Omit<SectionTopProps, 'title'> & {title?: string};

export function HomeSection({
  part,
  title = HOME_SECTIONS[part],
  children,
  ...top
}: SectionProps & {children: ReactNode}) {
  return (
    <section aria-label={title} data-opener-part={part}>
      <SectionTop part={part} title={title} {...top} />
      {children}
    </section>
  );
}

export function LoadingSection({
  part,
  count,
  height,
  still = false,
  ...heading
}: SectionProps & {count: number; height?: number; still?: boolean}) {
  if (count === 0) return null;
  return (
    <HomeSection part={part} {...heading}>
      <div
        aria-busy={!still || undefined}
        style={height ? {height} : undefined}
        className='flex flex-col overflow-hidden'
      >
        {!still && <LoadingLabel>{`Loading ${HOME_SECTIONS[part].toLowerCase()}`}</LoadingLabel>}
        <SectionRowBones part={part} count={count} still={still} />
      </div>
    </HomeSection>
  );
}

export function SectionNote({children}: {children: ReactNode}) {
  return <p className='py-3 font-text text-detail text-pretty text-ink-quiet'>{children}</p>;
}

type FailedProps = {
  part: HomeSectionKey;
  note?: ReactNode;
  count: number;
  height?: number;
} & ({title: string; failure: Failure} | {title?: undefined; children: ReactNode});

export function FailedSection({part, note, count, height, ...failed}: FailedProps) {
  const room = (
    <div style={height ? {height} : undefined} className='flex flex-col overflow-hidden'>
      <SectionRowBones part={part} count={count} still />
    </div>
  );
  return (
    <HomeSection part={part} note={note}>
      <HoldRoom room={count > 0 ? [room] : []}>
        {failed.title === undefined ? (
          failed.children
        ) : (
          <FailedLoad showsCode title={failed.title} failure={failed.failure} />
        )}
      </HoldRoom>
    </HomeSection>
  );
}
