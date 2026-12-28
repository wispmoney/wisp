import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {LineBone, WordBone} from './line-bone';
import {COLUMNS, NARROW} from './row-columns';

const SMALLER_MARK =
  '[--spacing-mark:var(--spacing-preview-mark)] [--spacing-row-gap:--spacing(2.5)]';

export function PreviewRow({
  leading,
  title,
  detail,
  value,
}: {
  leading?: ReactNode;
  title: ReactNode;
  detail: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className={cn('@container/rows', SMALLER_MARK)}>
      <div
        className={cn(
          'relative grid min-h-preview-row items-center gap-x-row-gap py-1 font-text text-preview text-ink',
          COLUMNS.plain,
          NARROW.row,
          leading && NARROW.besideMark,
        )}
      >
        <span
          className={cn(
            'flex min-w-0 items-center gap-row-gap',
            NARROW.text,
            leading && NARROW.mark,
          )}
        >
          {leading}
          <span className={cn('min-w-0 flex-1', NARROW.text)}>
            <span className={cn('block min-w-0 truncate clip-room', NARROW.title)}>{title}</span>
            <span
              data-detail
              className={cn(
                'mt-0.75 block text-detail text-balance wrap-anywhere text-ink-quiet',
                NARROW.detail,
                NARROW.detailTakesRoom,
              )}
            >
              {detail}
            </span>
          </span>
        </span>
        <span
          className={cn(
            'ml-auto text-right text-preview-amount whitespace-nowrap tabular-nums',
            NARROW.value,
          )}
        >
          {value}
        </span>
      </div>
    </div>
  );
}

export function PreviewRowBones({count, marked = true}: {count: number; marked?: boolean}) {
  return (
    <div aria-hidden data-preview-bones>
      {Array.from({length: count}, (_, index) => (
        <PreviewRow
          key={index}
          leading={marked && <LineBone className='size-preview-mark' />}
          title={<WordBone className='w-40' />}
          detail={<WordBone className='w-28' />}
          value={<WordBone className='w-14' />}
        />
      ))}
    </div>
  );
}
