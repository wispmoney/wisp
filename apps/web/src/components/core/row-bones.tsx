import {ROW_GRID, ROW_LEAD} from '@/components/core/row';
import {cn} from '@/utils/cn';

/** Stands in for `Row`s while they load, at their size, so nothing moves when they arrive. */
export function RowBones({count}: {count: number}) {
  return (
    <div aria-hidden className='motion-safe:animate-breathe'>
      {Array.from({length: count}, (_, index) => (
        <div key={index} data-bone-row className={ROW_GRID}>
          <span className={ROW_LEAD}>
            <span className='size-mark shrink-0 rounded-full bg-bone' />
            <span className='flex flex-1 flex-col gap-2.5'>
              <span className={cn('h-3.25 rounded-bone bg-bone', index % 2 ? 'w-1/3' : 'w-1/2')} />
              <span className='h-2.25 w-2/3 rounded-bone bg-bone' />
            </span>
          </span>
          <span className='h-3.25 w-14 rounded-bone bg-bone' />
        </div>
      ))}
    </div>
  );
}
