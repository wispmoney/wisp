import {formatCount} from '@/utils/count';

export type Count = {label: string; count: number};

export function CountStrip({counts}: {counts: readonly Count[]}) {
  return (
    <dl className='flex flex-wrap gap-y-4 overflow-x-clip border-y border-rule py-4.5 font-text has-[>:nth-child(4)]:*:min-w-2/5 wide:has-[>:nth-child(4)]:*:min-w-count'>
      {counts.map(({label, count}) => (
        <div
          key={label}
          className='-ml-px flex min-w-count flex-1 flex-col-reverse justify-end gap-1 border-l border-rule px-1 text-center'
        >
          <dt className='text-detail text-balance text-ink-quiet'>{label}</dt>
          <dd className='font-figure text-step-count text-ink'>{formatCount(count)}</dd>
        </div>
      ))}
    </dl>
  );
}
