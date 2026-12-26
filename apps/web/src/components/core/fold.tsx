import {ChevronRight} from 'lucide-react';
import {type ReactNode, type Ref, useId, useState} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

const LINE =
  'flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule py-1.5 text-left font-text text-fold text-ink-soft';
const FOLD = cn('row-surface', LINE);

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

export function FoldLine({
  title,
  value,
  aboveFold = false,
}: {
  title: ReactNode;
  value: ReactNode;
  aboveFold?: boolean;
}) {
  return (
    <p className={LINE}>
      <FoldWords title={title} value={value} />
      {aboveFold && <span className='size-4 shrink-0' />}
    </p>
  );
}

export function Fold({
  title,
  value,
  ref,
  shown,
  onShownChange,
  children,
}: {
  title: ReactNode;
  value?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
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
        ref={ref}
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
