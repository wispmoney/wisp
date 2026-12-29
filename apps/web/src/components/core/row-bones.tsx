import {Fragment, type ReactNode} from 'react';

import {cn} from '@/utils/cn';
import {inTurn} from '@/utils/in-turn';

import {Figure} from './figure';
import {LineBone, WordBone} from './line-bone';
import {RowLine, RowShape} from './row';
import {LIST_COLUMNS} from './row-columns';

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

export type BoneRows = readonly [RowWords, ...RowWords[]];

const USUAL: BoneRows = [
  {title: 'Example Department Store', detail: 'Groceries · Example account', value: '€100.00'},
  {title: 'Example Market', detail: 'Eating out · Example account', value: '€100.00'},
];
const ACCOUNTS: BoneRows = [{title: 'Example account', detail: '••4300', value: '€100.00'}];
const CELLS: [string, string] = ['Eating out', 'Example account'];

const wordsOf = (words: string | undefined) => words && <WordBone words={words} />;

export function RowBones({
  largeMark = false,
  rows = largeMark ? ACCOUNTS : USUAL,
  look = 'list',
  cells = false,
  marked = true,
  leadsOn = false,
  barred = false,
  ...grid
}: Omit<BoneGridProps, 'children'> & {
  rows?: BoneRows;
  look?: 'list' | 'wrapped';
  cells?: boolean;
  marked?: boolean;
  leadsOn?: boolean;
  barred?: boolean;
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
        } = inTurn(rows, index);
        const words = {
          title: wordsOf(title),
          detail: barred ? (
            <span data-share-bar className='block pt-1 pb-0.5'>
              <LineBone className='h-impact-track w-full' />
            </span>
          ) : (
            wordsOf(detail)
          ),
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
            leading={marked && <LineBone className='size-mark' />}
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
            icon={(leadsOn || value === undefined) && <LineBone className='size-4.25' />}
          />
        );
      }}
    </BoneGrid>
  );
}

export function WayBone({title, detail}: {title: string; detail: string}) {
  return (
    <RowLine
      look='way'
      leading={<LineBone className='size-way-mark' />}
      title={<WordBone words={title} />}
      detail={<WordBone words={detail} />}
    />
  );
}
