import {FileUp, LoaderCircle} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function DropArea({
  title,
  hint,
  over,
  busy = false,
  onClick,
  ...props
}: Omit<ComponentProps<'button'>, 'title' | 'children' | 'className' | 'type'> & {
  title: ReactNode;
  hint?: string;
  over: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type='button'
      data-over={(over && !busy) || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={cn(
        'flex min-h-drop-area w-full press flex-col items-center justify-center gap-1.5 rounded-field border border-dashed border-action/50 bg-action/4 p-5 text-center font-text text-balance focus-ring [--press-opacity:var(--press-opacity-negative)] focus-outside',
        'transition-[background-color,scale] duration-press not-aria-disabled:hover:bg-action/8 data-over:border-action data-over:bg-action/12',
      )}
      {...props}
    >
      {busy ? (
        <LoaderCircle
          aria-hidden
          className='size-6 icon-stroke text-action motion-safe:animate-spin'
        />
      ) : (
        <FileUp aria-hidden className='size-6 icon-stroke text-action' />
      )}
      <span
        className={cn('max-w-full text-nav-title wrap-anywhere', busy ? 'text-ink' : 'text-action')}
      >
        {title}
      </span>
      {hint && <span className='text-detail text-ink-quiet'>{hint}</span>}
    </button>
  );
}
