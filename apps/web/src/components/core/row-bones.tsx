import {Fragment, type ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {Figure} from './figure';
import {LineBone, WordBone} from './line-bone';
import {RowLine, RowShape} from './row';
import {LIST_COLUMNS, WAY_ROOM} from './row-columns';

type BoneGridProps = {
  count: number;
  columns?: keyof typeof LIST_COLUMNS;
  still?: boolean;
  children: (index: number) => ReactNode;
};

export function BoneGrid({count, columns = 1, still = false, children}: BoneGridProps) {
  return (
    <div aria-hidden className={cn('@container grow', still && '**:animate-none')}>
      <div className={cn('h-full', LIST_COLUMNS[columns])}>
        {Array.from({length: count}, (_, index) => (
          <div
            key={index}
            data-bone-row
            className='@container/rows relative flex min-h-row flex-col justify-center'
          >
            {children(index)}
          </div>
        ))}
      </div>
    </div>
  );
}

export type RowWords = {
  title: string;
  detail?: string;
  value?: string;
  lead?: string;
  cells?: [string, string | undefined];
  hasCellMark?: boolean;
};

const USUAL: RowWords[] = [
  {title: 'Example Department Store', detail: 'Groceries · Example account', value: '€100.00'},
  {title: 'Example Market', detail: 'Eating out · Example account', value: '€100.00'},
];
const ACCOUNTS: RowWords[] = [{title: 'Example account', detail: '••4300', value: '€100.00'}];
const CELLS: [string, string] = ['Eating out', 'Example account'];

const wordsOf = (words: string | undefined) => words && <WordBone words={words} />;

export function RowBones({
  largeMark = false,
  rows = largeMark ? ACCOUNTS : USUAL,
  look = 'list',
  cells = false,
  marked = true,
  dotted = false,
  ...grid
}: Omit<BoneGridProps, 'children'> & {
  rows?: RowWords[];
  look?: 'list' | 'wrapped';
  cells?: boolean;
  marked?: boolean;
  dotted?: boolean;
  largeMark?: boolean;
}) {
  return (
    <BoneGrid {...grid}>
      {(index) => {
        const {
          title,
          detail,
          value,
          lead,
          cells: inCells = cells ? CELLS : undefined,
          hasCellMark = true,
        } = rows[index % rows.length];
        const words = {
          title: wordsOf(title),
          detail: wordsOf(detail),
          value: value && (
            <Figure size='amount' longest={{text: value}}>
              <WordBone words={value} />
            </Figure>
          ),
        };
        if (largeMark)
          return (
            <div className='**:text-transparent'>
              <RowLine leading={<LineBone className='size-way-mark' />} {...words} />
            </div>
          );
        return (
          <RowShape
            look={look}
            leading={marked && <LineBone className={dotted ? 'size-2.5' : 'size-mark'} />}
            {...words}
            lead={wordsOf(lead)}
            cells={
              inCells && [
                <Fragment key='first'>
                  {hasCellMark && <LineBone className='size-cell-mark' />}
                  <span>{wordsOf(inCells[0])}</span>
                </Fragment>,
                inCells[1] && <span key='second'>{wordsOf(inCells[1])}</span>,
              ]
            }
            icon={value === undefined && <LineBone className='size-4.25' />}
          />
        );
      }}
    </BoneGrid>
  );
}

export function WayBone() {
  return (
    <div aria-hidden className={cn('flex items-center gap-3.5', WAY_ROOM)}>
      <LineBone className='size-way-mark' />
      <span>
        <WordBone className='w-28 text-nav-title' />
        <WordBone className='mt-0.75 w-40 text-detail' />
      </span>
    </div>
  );
}
