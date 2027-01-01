import {ChevronDown} from 'lucide-react';
import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {SELECT_BAR} from './select-look';

export const SelectBarWaiting = ({mark, words}: {mark: ReactNode; words: string}) => (
  <div aria-hidden className={cn(SELECT_BAR, 'items-center font-text')}>
    {mark}
    <span className='min-w-0 flex-1 truncate'>{words}</span>
    <ChevronDown className='text-ink-quiet' />
  </div>
);
