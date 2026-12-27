import {ChevronRight} from 'lucide-react';
import {type ReactNode, useId, useState} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

const FOLD =
  'row-surface flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule py-1.5 text-left font-text text-fold text-ink-soft';

function FoldWords({title, value}: {title: ReactNode; value?: ReactNode}) {
  return (
    <span className='flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3'>
      <span className='min-w-0 text-pretty wrap-anywhere'>{title}</span>
      {value && (
        <span className='text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
          {value}
        </span>
      )}
    </span>
  );
}

export function Fold({
  title,
  value,
  shown,
  onShownChange,
  children,
}: {
  title: ReactNode;
  value?: ReactNode;
  children: ReactNode;
} & (
  | {shown: boolean; onShownChange: (shown: boolean) => void}
  | {shown?: undefined; onShownChange?: undefined}
)) {
  const [isOpened, setIsOpened] = useState(false);
  const open = shown ?? isOpened;
  const setOpen = onShownChange ?? setIsOpened;
  const contentId = useId();
  return (
    <>
      <button
        type='button'
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(!open)}
        className={FOLD}
      >
        <FoldWords title={title} value={value} />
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
