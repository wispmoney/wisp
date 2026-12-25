import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import {LoadingLabel} from '@/components/shared/loading';
import type {Failure} from '@/hooks/use-held-failure';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-layout';

type SectionProps = {
  part: HomeSectionKey;
  action?: ReactNode;
};

export function HomeSection({part, action, children}: SectionProps & {children: ReactNode}) {
  const title = HOME_SECTIONS[part];
  return (
    <section aria-label={title} data-home-part={part}>
      <SectionHeading title={title} action={action} />
      {children}
    </section>
  );
}

export function LoadingSection({
  part,
  action,
  count,
  height,
  still = false,
}: SectionProps & {count: number; height?: number; still?: boolean}) {
  if (count === 0) return null;
  return (
    <HomeSection part={part} action={action}>
      <div
        aria-busy={!still || undefined}
        style={height ? {height} : undefined}
        className='overflow-hidden'
      >
        {!still && <LoadingLabel>{`Loading ${HOME_SECTIONS[part].toLowerCase()}`}</LoadingLabel>}
        <RowBones count={count} columns={2} still={still} />
      </div>
    </HomeSection>
  );
}

export function LoadingTogether({counts}: {counts: number[]}) {
  return (
    <div aria-busy>
      <LoadingLabel>Loading the rest of Home</LoadingLabel>
      <div aria-hidden className='flex flex-col gap-8'>
        {counts.map((count, index) => (
          <div key={index}>
            <SectionHeading title={<WordBone className='w-40' />} />
            <RowBones count={count} columns={2} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FailedSection({
  part,
  title,
  failure,
}: {
  part: HomeSectionKey;
  title: string;
  failure: Failure;
}) {
  return (
    <HomeSection part={part}>
      <FailedLoad showsCode title={title} failure={failure} />
    </HomeSection>
  );
}
