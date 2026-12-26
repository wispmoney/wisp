import type {ReactNode} from 'react';

import {BoneOver, LineBone, WordBone} from '@/components/core/line-bone';
import {BoneGrid, RowBones, type RowWords} from '@/components/core/row-bones';
import {TaskRow} from '@/components/core/task-row';
import {useWide} from '@/components/core/use-wide';
import {LoadingLabel} from '@/components/shared/loading';

import {HOME_SECTIONS, type HomeSectionKey} from '../utils/section-names';
import {SectionTop, type SectionTopProps} from './section-top';

type SectionBones = SectionTopProps & {count: number; height?: number};

export function ActionBone({children}: {children: ReactNode}) {
  return (
    <span className='mr-0.75 flex'>
      <BoneOver>{children}</BoneOver>
    </span>
  );
}

type ListPart = Exclude<HomeSectionKey, 'needs'>;

const PAYMENTS: RowWords[] = [
  {title: 'Example Department Store', detail: '30 Sep · Health and fitness', value: '-€100.00'},
  {title: 'Example Market', detail: '30 Sep · Groceries', value: '-€100.00'},
];

const ROWS: Record<ListPart, RowWords[]> = {
  categories: [
    {title: 'Housing and utilities', value: '€1,000.00'},
    {title: 'Groceries', value: '€100.00'},
    {title: 'Health and fitness', value: '€100.00'},
  ],
  standsOut: [
    {title: 'Shopping is €100 above usual', detail: '€300 so far · usually €200 by 30 Sep'},
    {title: 'Example Shop went up €10.00', detail: '€100.00 since 30 Sep'},
    {title: 'New recurring payment: Example Gym', detail: '€100.00 · first on 30 Sep'},
  ],
  coming: [{title: 'Example Shop', detail: 'Wed 30 Sep', value: '€100.00'}],
  latest: PAYMENTS,
};

const PAYMENT_LINES = PAYMENTS.map((payment): RowWords => ({
  ...payment,
  lead: '30 Sep',
  cells: ['Eating out', 'Example account'],
}));

function PartRows({part, count, still}: {part: HomeSectionKey; count: number; still?: boolean}) {
  const wide = useWide();
  if (part === 'needs')
    return (
      <BoneGrid count={count} still={still}>
        {() => (
          <TaskRow
            icon={<LineBone className='size-mark' />}
            title={<WordBone words='30 uncategorized transactions' />}
            detail={<WordBone words='Choose their categories' />}
            action={
              <span className='flex min-h-link items-center text-link'>
                <WordBone words='Categorize' />
              </span>
            }
          />
        )}
      </BoneGrid>
    );
  return (
    <RowBones
      count={count}
      rows={part === 'latest' && wide ? PAYMENT_LINES : ROWS[part]}
      look={part === 'standsOut' || part === 'coming' ? 'wrapped' : 'list'}
      still={still}
    />
  );
}

export function SectionRowBones({
  part,
  count,
  still,
}: Pick<SectionBones, 'part' | 'count'> & {still?: boolean}) {
  return (
    <>
      {part === 'categories' && (
        <div className='pt-1 pb-2'>
          <LineBone className='h-share-bar w-full' />
        </div>
      )}
      <div className='flex grow flex-col [--lead-width:var(--spacing-date)]'>
        <PartRows part={part} count={count} still={still} />
      </div>
    </>
  );
}

export function GreyRows({
  height,
  ...rows
}: {
  part: HomeSectionKey;
  count: number;
  height?: number;
  still?: boolean;
}) {
  return (
    <div style={height ? {height} : undefined} className='flex flex-col overflow-hidden'>
      <SectionRowBones {...rows} />
    </div>
  );
}

export function HomeBones({label, sections}: {label?: string; sections: SectionBones[]}) {
  return (
    <div aria-busy>
      {label && <LoadingLabel>{label}</LoadingLabel>}
      <div aria-hidden className='flex flex-col gap-8'>
        {sections.map(({part, count, height, action, ...heading}) => (
          <div key={part} data-bones={part}>
            <SectionTop
              part={part}
              {...heading}
              title={<BoneOver>{heading.title ?? HOME_SECTIONS[part]}</BoneOver>}
              action={part === 'latest' ? <ActionBone>{action}</ActionBone> : action}
            />
            <GreyRows part={part} count={count} height={height} />
          </div>
        ))}
      </div>
    </div>
  );
}
