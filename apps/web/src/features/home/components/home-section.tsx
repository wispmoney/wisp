import type {ComponentProps, ReactNode} from 'react';

import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import {FailedList, ListSection, LoadingList} from '@/components/shared/list-section';
import {LoadingLabel} from '@/components/shared/loading';
import type {Failure} from '@/hooks/use-held-failure';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-layout';

type SectionProps = {part: HomeSectionKey};

export function HomeSection(
  props: SectionProps & Omit<ComponentProps<typeof ListSection>, 'title' | 'part'>,
) {
  return <ListSection title={HOME_SECTIONS[props.part]} {...props} />;
}

export function LoadingSection(
  props: SectionProps & {action?: ReactNode; count: number; height?: number; still?: boolean},
) {
  return <LoadingList title={HOME_SECTIONS[props.part]} columns={2} {...props} />;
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
}: SectionProps & {title: string; failure: Failure}) {
  return (
    <FailedList title={HOME_SECTIONS[part]} part={part} failedTitle={title} failure={failure} />
  );
}
