import type {ReactNode} from 'react';

import {LineBone, WordBone} from './line-bone';

export function PreviewRow({
  leading,
  title,
  detail,
  value,
}: {
  leading: ReactNode;
  title: ReactNode;
  detail: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className='flex min-h-preview-row items-center gap-2.5 py-1 font-text text-preview text-ink'>
      {leading}
      <span className='min-w-0 flex-1'>
        <span className='block truncate'>{title}</span>
        <span className='mt-0.75 block text-detail text-pretty wrap-anywhere text-ink-quiet'>
          {detail}
        </span>
      </span>
      <span className='shrink-0 text-preview-amount whitespace-nowrap tabular-nums'>{value}</span>
    </div>
  );
}

export function PreviewRowBones({count}: {count: number}) {
  return (
    <div aria-hidden>
      {Array.from({length: count}, (_, index) => (
        <PreviewRow
          key={index}
          leading={<LineBone className='size-preview-mark' />}
          title={<WordBone className='w-40' />}
          detail={<WordBone className='w-28' />}
          value={<WordBone className='w-14' />}
        />
      ))}
    </div>
  );
}
