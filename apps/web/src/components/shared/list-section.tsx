import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import type {Failure} from '@/hooks/use-held-failure';

import {LoadingLabel} from './loading';

type SectionProps = {
  title: string;
  part: string;
  action?: ReactNode;
};

export function ListSection({title, part, action, children}: SectionProps & {children: ReactNode}) {
  return (
    <section aria-label={title} data-opener-part={part}>
      <SectionHeading title={title} action={action} />
      {children}
    </section>
  );
}

type LoadingRowsProps = {
  label: string;
  count: number;
  columns?: 1 | 2;
  height?: number;
  still?: boolean;
};

export function LoadingRows({label, count, columns, height, still = false}: LoadingRowsProps) {
  return (
    <div
      aria-busy={!still || undefined}
      style={height ? {height} : undefined}
      className='overflow-hidden'
    >
      {!still && <LoadingLabel>{label}</LoadingLabel>}
      <RowBones count={count} columns={columns} still={still} />
    </div>
  );
}

export function LoadingList({
  title,
  part,
  action,
  count,
  ...rows
}: SectionProps & Omit<LoadingRowsProps, 'label'>) {
  if (count === 0) return null;
  return (
    <ListSection {...{title, part, action}}>
      <LoadingRows label={`Loading ${title.toLowerCase()}`} count={count} {...rows} />
    </ListSection>
  );
}

export function FailedList({
  title,
  part,
  failedTitle,
  failure,
}: Omit<SectionProps, 'action'> & {failedTitle: string; failure: Failure}) {
  return (
    <ListSection title={title} part={part}>
      <FailedLoad showsCode title={failedTitle} failure={failure} />
    </ListSection>
  );
}
