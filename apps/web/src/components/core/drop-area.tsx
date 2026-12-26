import {FileUp} from 'lucide-react';
import type {ComponentProps} from 'react';

import {cn} from '@/utils/cn';

export function DropArea({
  title,
  hint,
  over,
  ...props
}: Omit<ComponentProps<'button'>, 'title' | 'children' | 'className' | 'type'> & {
  title: string;
  hint?: string;
  over: boolean;
}) {
  return (
    <button
      type='button'
      data-over={over || undefined}
      className={cn(
        'flex min-h-drop-area w-full press flex-col items-center justify-center gap-1.5 rounded-field border border-dashed border-action/50 bg-action/4 p-5 text-center font-text text-balance focus-outside',
        'transition-[background-color,scale] duration-press hover:bg-action/8 data-over:border-action data-over:bg-action/12',
      )}
      {...props}
    >
      <FileUp aria-hidden className='size-6 icon-stroke text-action' />
      <span className='text-nav-title text-action'>{title}</span>
      {hint && <span className='text-detail text-ink-quiet'>{hint}</span>}
    </button>
  );
}
