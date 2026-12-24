import {ChevronRight} from 'lucide-react';
import {type ReactNode, useId, useState} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

const FOLD =
  'row-surface flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule py-1.5 text-left font-text text-fold text-ink-soft';

export function Fold({
  title,
  startsOpen = false,
  children,
}: {
  title: ReactNode;
  startsOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startsOpen);
  const contentId = useId();
  return (
    <>
      <button
        type='button'
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(!open)}
        className={cn(FOLD, 'cursor-pointer')}
      >
        <span className='min-w-0 text-pretty wrap-anywhere'>{title}</span>
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 icon-stroke text-ink-quiet transition-transform duration-change ease-settle motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
      </button>
      <div id={contentId} hidden={!open}>
        {open && children}
      </div>
    </>
  );
}

export function FoldBones() {
  return (
    <div className={FOLD}>
      <WordBone className='w-20' />
    </div>
  );
}
