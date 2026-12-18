import {Loader} from 'lucide-react';

export const FIELD_SAVE_STATE_ROOM = 'pr-20';

export function FieldSaveState({id, state}: {id: string; state: 'saving' | 'saved' | 'idle'}) {
  return (
    <span
      id={id}
      role='status'
      aria-live='polite'
      className='pointer-events-none absolute top-0 right-2.5 flex h-8 items-center gap-1 text-label text-muted-foreground max-sm:h-11 pointer-coarse:h-11'
    >
      {state === 'saving' && (
        <>
          <Loader aria-hidden='true' className='size-3 animate-slow-spin' />
          Saving…
        </>
      )}
      {state === 'saved' && 'Saved'}
    </span>
  );
}
