import {Loader} from 'lucide-react';

/** Room a field keeps at its end for its save state, so typed text never runs under it. */
export const FIELD_SAVE_STATE_ROOM = 'pr-20';

/**
 * A field's save state, inside the field at its end, level with its first line: "Saving…" while it saves, then "Saved"
 * until the next edit. The field's wrapper is `relative` and the field keeps `FIELD_SAVE_STATE_ROOM` for it.
 */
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
