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
