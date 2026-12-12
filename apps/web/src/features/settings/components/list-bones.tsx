import {ChevronRight} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';

import {Bone, LoadingLabel, SentenceBone, TextBone} from '@/features/dashboard/components/loading';

/** Enough to fill the tallest panel; more would only make it scroll. */
const MAX_ROWS = 14;

/** Waits a moment before it shows, so a fast answer replaces nothing on screen. Its room is held from the start. */
export function LoadingShape({label, children}: {label: string; children: ReactNode}) {
  return (
    <div
      role='status'
      className='animate-in delay-150 duration-150 fade-in-0 fill-mode-backwards motion-reduce:duration-0'
    >
      <LoadingLabel>{label}</LoadingLabel>
      {children}
    </div>
  );
}

/**
 * A loading list: as many rows as it last had here. An empty list, or one never loaded on this device, holds only the
 * line it shows when empty, so nobody sees rows that then disappear.
 */
export function ListBones({
  label,
  size = 0,
  empty,
  row = <RowBone />,
}: {
  label: string;
  size?: number;
  empty: string;
  row?: ReactNode;
}) {
  return (
    <LoadingShape label={label}>
      {size > 0 ? (
        <div aria-hidden='true'>
          {Array.from({length: Math.min(size, MAX_ROWS)}, (_, index) => (
            <Fragment key={index}>{row}</Fragment>
          ))}
        </div>
      ) : (
        <p className='py-3 text-body-small'>
          <SentenceBone>{empty}</SentenceBone>
        </p>
      )}
    </LoadingShape>
  );
}

/** A row with a round tile, a name and a line under it, ending in its button, or a chevron where the row opens. */
export function RowBone({action}: {action?: string}) {
  return (
    <div className='flex min-h-14 items-center gap-3 border-b border-border/60 py-2'>
      <Bone className='size-9 shrink-0 rounded-full' />
      <span className='min-w-0 flex-1'>
        <span className='block text-body'>
          <TextBone className='w-[9em]' />
        </span>
        <span className='block text-body-small'>
          <TextBone className='w-[7em]' />
        </span>
      </span>
      {action ? (
        <span className='flex h-7 shrink-0 items-center text-body-small max-sm:h-11 pointer-coarse:h-11'>
          <SentenceBone>{action}</SentenceBone>
        </span>
      ) : (
        <ChevronRight className='size-4 shrink-0 text-faint' />
      )}
    </div>
  );
}

/** A heading line's action while the group loads, as tall and as wide as the action, so the line doesn't move. */
export function ActionBone({children}: {children: string}) {
  return (
    <span className='flex h-7 items-center px-2 text-body-small max-sm:h-11 pointer-coarse:h-11'>
      <SentenceBone>{children}</SentenceBone>
    </span>
  );
}
