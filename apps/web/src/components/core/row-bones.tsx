import {cn} from '@/utils/cn';

import {LineBone, WordBone} from './line-bone';
import {CELLS_ROW, FOLDED_ROOM, LIST_COLUMNS, ROW_ROOM, WAY_ROOM} from './row-columns';

type RowBonesProps = {
  count: number;
  columns?: keyof typeof LIST_COLUMNS;
  cells?: boolean;
  still?: boolean;
  largeMark?: boolean;
};

export function RowBones({
  count,
  columns = 1,
  cells = false,
  still = false,
  largeMark = false,
}: RowBonesProps) {
  return (
    <div aria-hidden className={cn('@container', !still && 'motion-safe:animate-breathe')}>
      <div className={LIST_COLUMNS[columns]}>
        {Array.from({length: count}, (_, index) => (
          <div key={index} data-bone-row className='@container/rows'>
            <div
              className={cn(
                'flex min-h-row items-center',
                ROW_ROOM,
                cells && CELLS_ROW,
                !largeMark && FOLDED_ROOM,
              )}
            >
              <span
                className={cn(
                  'row-bones w-full',
                  largeMark && '[--spacing-bone-mark:var(--spacing-way-mark)]',
                  cells && 'wide:h-bone-mark',
                )}
              />
            </div>
          </div>
        ))}
      </div>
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
