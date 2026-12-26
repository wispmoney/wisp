import type {ComponentProps, ReactNode} from 'react';

import {FailedList, ListSection, LoadingList} from '@/components/shared/list-section';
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

export function FailedSection({
  part,
  title,
  failure,
}: SectionProps & {title: string; failure: Failure}) {
  return (
    <FailedList title={HOME_SECTIONS[part]} part={part} failedTitle={title} failure={failure} />
  );
}
