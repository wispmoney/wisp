import {ChevronRight} from 'lucide-react';
import {type ReactNode, createContext, use, useId, useMemo, useState} from 'react';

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

type Kept = {open: readonly string[]; onChange: (open: readonly string[]) => void};

const KeptFolds = createContext<Kept | null>(null);

export function KeepsFolds({open, onChange, children}: Kept & {children: ReactNode}) {
  const kept = useMemo(() => ({open, onChange}), [open, onChange]);
  return <KeptFolds value={kept}>{children}</KeptFolds>;
}

function useFold(name: string | undefined) {
  const kept = use(KeptFolds);
  const [isOpen, setOpen] = useState(false);
  if (!kept || !name) return [isOpen, () => setOpen(!isOpen)] as const;
  const others = kept.open.filter((one) => one !== name);
  const isKept = others.length < kept.open.length;
  return [isKept, () => kept.onChange(isKept ? others : [...others, name])] as const;
}

export function Fold({
  name,
  title,
  value,
  children,
}: {
  name?: string;
  title: ReactNode;
  value?: ReactNode;
  children: ReactNode;
}) {
  const [open, toggle] = useFold(name);
  const contentId = useId();
  return (
    <>
      <button
        type='button'
        aria-expanded={open}
        aria-controls={contentId}
        onClick={toggle}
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
