import {cn} from '@/utils/cn';

import {startsAt} from './starts-at';

type WireProps = {passes: readonly number[]; className?: string};

export const Wire = ({passes, className}: WireProps) => (
  <span className={cn('relative block overflow-hidden py-1', className)}>
    <span className='block site-wire' />
    {passes.map((at) => (
      <span key={at} data-passes style={startsAt(at)} className='absolute inset-y-0 left-0 w-full'>
        <span className='mx-auto block size-2 rounded-full bg-spending' />
      </span>
    ))}
  </span>
);
