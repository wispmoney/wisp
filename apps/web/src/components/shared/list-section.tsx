import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';
import type {Failure} from '@/hooks/use-held-failure';

import {LoadingLabel} from './loading';
import {useIsOutline} from './use-outline';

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
  marked?: boolean;
  still?: boolean;
};

export function LoadingRows({
  label,
  count,
  columns,
  height,
  marked,
  still = false,
}: LoadingRowsProps) {
  const loads = !useIsOutline() && !still;
  return (
    <div
      aria-busy={loads || undefined}
      style={height ? {height} : undefined}
      className='overflow-hidden'
    >
      {loads && <LoadingLabel>{label}</LoadingLabel>}
      <RowBones count={count} columns={columns} marked={marked} still={still} />
    </div>
  );
}

export function LoadingList({
  title,
  part,
  action,
  count,
  isPlaced = true,
  ...rows
}: SectionProps & Omit<LoadingRowsProps, 'label'> & {isPlaced?: boolean}) {
  if (count === 0) return null;
  const label = `Loading ${title.toLowerCase()}`;
  if (!isPlaced) return <LoadingTogether label={label} counts={[count]} />;
  return (
    <ListSection {...{title, part, action}}>
      <LoadingRows label={label} count={count} {...rows} />
    </ListSection>
  );
}

export function LoadingTogether({
  label,
  counts,
  headings = [],
  ends = [],
}: {
  label: string;
  counts: number[];
  headings?: ReactNode[];
  ends?: ReactNode[];
}) {
  return (
    <div aria-busy>
      <LoadingLabel>{label}</LoadingLabel>
      <div aria-hidden className='flex flex-col gap-8'>
        {counts.map((count, index) => (
          <div key={index}>
            {headings[index] ?? <SectionHeading title={<WordBone className='w-40' />} />}
            <RowBones count={count} columns={2} />
            {ends[index]}
          </div>
        ))}
      </div>
    </div>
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
      <FailedLoad title={failedTitle} failure={failure} />
    </ListSection>
  );
}
