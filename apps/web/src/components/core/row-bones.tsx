import {cn} from '@/utils/cn';

import {LIST_COLUMNS} from './row-columns';

type RowBonesProps = {
  count: number;
  columns?: keyof typeof LIST_COLUMNS;
  still?: boolean;
};

export function RowBones({count, columns = 1, still = false}: RowBonesProps) {
  return (
    <div aria-hidden className={cn('@container', !still && 'motion-safe:animate-breathe')}>
      <div className={LIST_COLUMNS[columns]}>
        {Array.from({length: count}, (_, index) => (
          <div key={index} data-bone-row className='flex min-h-row items-center py-1 wide:py-0'>
            <span className='row-bones w-full' />
          </div>
        ))}
      </div>
    </div>
  );
}
