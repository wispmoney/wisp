import {ChevronRight} from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  createContext,
  use,
  useId,
  useMemo,
  useState,
} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

const ROW =
  'row-surface flex min-h-fold w-full items-center justify-between gap-3 border-t border-rule py-1.5 text-left font-text';
const FOLD = cn(ROW, 'text-fold text-ink-soft');
const STATIC_LOOK = {
  details: FOLD,
  page: cn(ROW, 'text-fold-page text-ink'),
} as const;

function FoldWords({title, value}: {title: ReactNode; value?: ReactNode}) {
  return (
    <span className='flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3'>
      <span className='min-w-0 text-balance wrap-anywhere'>{title}</span>
      {value && (
        <span className='text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
          {value}
        </span>
      )}
    </span>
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
  leading,
  title,
  value,
  shown,
  onShownChange,
  children,
}: {
  name?: string;
  leading?: ReactNode;
  title: ReactNode;
  value?: ReactNode;
  children: ReactNode;
} & (
  | {shown: boolean; onShownChange: (shown: boolean) => void}
  | {shown?: undefined; onShownChange?: undefined}
)) {
  const [ownOpen, toggleOwn] = useFold(name);
  const open = shown ?? ownOpen;
  const toggle = onShownChange ? () => onShownChange(!open) : toggleOwn;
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
        {leading}
        <FoldWords title={title} value={value} />
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 icon-stroke text-ink-quiet transition-transform duration-change ease-settle motion-reduce:transition-none',
            open && 'rotate-90',
          )}
        />
      </button>
      <div id={contentId} data-fold hidden={!open}>
        {open && children}
      </div>
    </>
  );
}

export function StaticFold({
  title,
  size = 'details',
  open,
  children,
}: {
  title: ReactNode;
  size?: keyof typeof STATIC_LOOK;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open} className='group/fold'>
      <summary className={cn(STATIC_LOOK[size], 'cursor-pointer list-none')}>
        <FoldWords title={title} />
        <ChevronRight
          aria-hidden
          className='size-4 shrink-0 icon-stroke text-ink-quiet transition-transform duration-change ease-settle group-open/fold:rotate-90 motion-reduce:transition-none'
        />
      </summary>
      {children}
    </details>
  );
}

export function FoldStep({
  title,
  value,
  ...props
}: Omit<ComponentProps<'button'>, 'title' | 'value' | 'type' | 'className' | 'children'> & {
  title: ReactNode;
  value?: ReactNode;
}) {
  return (
    <button type='button' {...props} className={FOLD}>
      <FoldWords title={title} value={value} />
      <ChevronRight aria-hidden className='size-4 shrink-0 icon-stroke text-ink-quiet' />
    </button>
  );
}

export function FoldBones({leading}: {leading?: ReactNode}) {
  return (
    <div className={FOLD}>
      {leading}
      <span className='flex min-w-0 flex-1'>
        <WordBone className='w-20' />
      </span>
    </div>
  );
}
