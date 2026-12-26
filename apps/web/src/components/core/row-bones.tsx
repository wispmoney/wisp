import {cn} from '@/utils/cn';

import {LineBone, WordBone} from './line-bone';
import {
  CELLS_ROW,
  FOLDED_ROOM,
  LEAD_COLUMNS,
  LIST_COLUMNS,
  ROW_ROOM,
  WAY_ROOM,
} from './row-columns';

type RowBonesProps = {
  count: number;
  columns?: keyof typeof LIST_COLUMNS;
  cells?: boolean;
  dated?: boolean;
  lines?: 1 | 2;
  end?: 'amount' | 'icon';
  still?: boolean;
  largeMark?: boolean;
};

function Bar({className}: {className: string}) {
  return (
    <span className={cn('inline-block h-[0.7em] max-w-full rounded-full bg-bone', className)} />
  );
}

export function RowBones({
  count,
  columns = 1,
  cells = false,
  dated = false,
  lines = 2,
  end = 'amount',
  still = false,
  largeMark = false,
}: RowBonesProps) {
  return (
    <div aria-hidden className={cn('@container grow', !still && 'motion-safe:animate-breathe')}>
      <div className={cn('h-full auto-rows-fr', LIST_COLUMNS[columns])}>
        {Array.from({length: count}, (_, index) => (
          <div
            key={index}
            data-bone-row
            className='group/bone @container/rows flex flex-col justify-center'
          >
            <div
              className={cn(
                'flex min-h-row items-center gap-x-row-gap text-row',
                ROW_ROOM,
                cells && CELLS_ROW,
                dated && 'wide:hidden',
                !largeMark && FOLDED_ROOM,
              )}
            >
              <span
                className={cn(
                  'shrink-0 rounded-full bg-bone',
                  largeMark ? 'size-way-mark' : 'size-mark',
                )}
              />
              <span className='min-w-0 flex-1'>
                <span className='block'>
                  <Bar className='w-40 max-w-[48%] group-even/bone:max-w-[34%]' />
                </span>
                {lines === 2 && (
                  <span className={cn('mt-0.75 block text-detail', cells && 'wide:hidden')}>
                    <Bar className='w-48 max-w-[66%]' />
                  </span>
                )}
              </span>
              <Bar className={end === 'icon' ? 'w-4.25' : 'w-15'} />
            </div>
            {dated && <DatedCells />}
          </div>
        ))}
      </div>
    </div>
  );
}

function DatedCells() {
  return (
    <div
      className={cn(
        'hidden items-center gap-x-row-gap text-row wide:grid',
        ROW_ROOM,
        CELLS_ROW,
        LEAD_COLUMNS.cells,
      )}
    >
      <span className='min-w-(--spacing-date) text-date'>
        <Bar className='w-8' />
      </span>
      <span className='flex min-w-0 items-center gap-row-gap'>
        <span className='size-mark shrink-0 rounded-full bg-bone' />
        <Bar className='w-28' />
      </span>
      <Bar className='w-28' />
      <Bar className='hidden w-24 roomy:inline-block' />
      <Bar className='ml-auto w-15' />
    </div>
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
