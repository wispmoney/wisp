import type {ReactNode} from 'react';

import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {SectionHeading} from '@/components/core/section-heading';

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

export function LoadingTogether({
  label,
  counts,
  headings = [],
  aboveRows,
  marked,
  ends = [],
}: {
  label: string;
  counts: number[];
  headings?: ReactNode[];
  aboveRows?: ReactNode;
  marked?: boolean;
  ends?: ReactNode[];
}) {
  return (
    <div aria-busy>
      <LoadingLabel>{label}</LoadingLabel>
      <div aria-hidden className='flex flex-col gap-8'>
        {counts.map((count, index) => (
          <div key={index}>
            {headings[index] ?? <SectionHeading title={<WordBone className='w-40' />} />}
            {index === 0 && aboveRows}
            <RowBones count={count} columns={2} marked={marked} />
            {ends[index]}
          </div>
        ))}
      </div>
    </div>
  );
}
