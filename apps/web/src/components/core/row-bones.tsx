import {cn} from '@/utils/cn';

import {LIST_COLUMNS} from './row-columns';

type RowBonesProps = {
  count: number;
  columns?: keyof typeof LIST_COLUMNS;
  cells?: boolean;
  still?: boolean;
};

export function RowBones({count, columns = 1, cells = false, still = false}: RowBonesProps) {
  return (
    <div aria-hidden className={cn('@container', !still && 'motion-safe:animate-breathe')}>
      <div className={LIST_COLUMNS[columns]}>
        {Array.from({length: count}, (_, index) => (
          <div key={index} data-bone-row className='@container/rows'>
            <div
              className={cn(
                'flex min-h-row items-center @max-phone/rows:py-1',
                cells && 'wide:h-row',
              )}
            >
              <span className='row-bones max-h-full w-full' />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WayBone() {
  return (
    <div aria-hidden className='flex min-h-way items-center gap-3.5 motion-safe:animate-breathe'>
      <span className='size-way-mark shrink-0 rounded-full bg-surface' />
      <span className='h-3.5 w-40 rounded-full bg-surface' />
    </div>
  );
}
