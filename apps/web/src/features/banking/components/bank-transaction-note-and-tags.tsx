import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction, type Tag} from '@wisp/contracts';
import {Plus, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {Button} from '@/components/ui/button';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {HttpError, wasToasted} from '@/utils/api';

import {useCreateTag, useUpdateNote, useUpdateTransactionTags} from '../api/use-notes-and-tags';
import {TagPicker} from './tag-picker';

/** The owner's note and tags on one transaction, in its details. */
export function BankTransactionNoteAndTags({transaction}: {transaction: BankTransaction}) {
  return (
    <section
      aria-label='Note and tags'
      className='divide-y overflow-hidden rounded-lg border bg-card'
    >
      <Note key={transaction.id} transaction={transaction} />
      <Tags transaction={transaction} />
    </section>
  );
}

/**
 * Saved when the box loses focus, and when the details close or move to another row while it still holds an edit, so
 * nothing typed is lost to a swipe.
 */
function Note({transaction}: {transaction: BankTransaction}) {
  const {updateNote, isPending} = useUpdateNote();
  const saved = transaction.note ?? '';
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState<'idle' | 'saved'>('idle');
  const id = `note-${transaction.id}`;
  // What was typed and what is stored or being stored, read by the save that runs as the box goes away.
  const typed = useRef(saved);
  const stored = useRef(saved);
  useEffect(() => {
    stored.current = saved;
  }, [saved]);

  const save = useCallback(async () => {
    const next = typed.current.trim();
    if (next === stored.current) return;
    const before = stored.current;
    stored.current = next;
    try {
      await updateNote({id: transaction.id, note: next || null});
      setStatus('saved');
    } catch (error) {
      stored.current = before;
      if (!wasToasted(error)) toast.error("Couldn't save the note. Try again.");
    }
  }, [updateNote, transaction.id]);
  useEffect(() => () => void save(), [save]);

  return (
    <div className='grid gap-2 p-4'>
      <div className='flex items-center justify-between gap-3'>
        <label htmlFor={id} className='text-body-small font-medium text-muted-foreground'>
          Note
        </label>
        <span
          id={`${id}-status`}
          role='status'
          aria-live='polite'
          className='text-body-small text-muted-foreground'
        >
          {isPending ? 'Saving…' : status === 'saved' && draft.trim() === saved ? 'Saved' : ''}
        </span>
      </div>
      <textarea
        id={id}
        value={draft}
        rows={2}
        maxLength={BANK_TRANSACTION_NOTE_MAX_LENGTH}
        placeholder='Add a note'
        aria-describedby={`${id}-status`}
        onChange={(event) => {
          typed.current = event.target.value;
          setDraft(event.target.value);
          setStatus('idle');
        }}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save();
        }}
        className='field-sizing-content min-h-16 w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-base wrap-anywhere placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-body'
      />
    </div>
  );
}

function Tags({transaction}: {transaction: BankTransaction}) {
  const {updateTransactionTags, isPending} = useUpdateTransactionTags();
  const {createTag, isPending: isCreating} = useCreateTag();
  const [open, setOpen] = useState(false);
  const ids = transaction.tags.map(({id}) => id);
  const busy = isPending || isCreating;

  const save = async (tagIds: string[]) => {
    try {
      await updateTransactionTags({id: transaction.id, tagIds});
    } catch (error) {
      if (!wasToasted(error)) toast.error("Couldn't save the tags. Try again.");
    }
  };
  const toggle = (tag: Tag) =>
    void save(ids.includes(tag.id) ? ids.filter((id) => id !== tag.id) : [...ids, tag.id]);
  const create = async (name: string) => {
    try {
      const tag = await createTag({name});
      await save([...ids, tag.id]);
    } catch (error) {
      if (wasToasted(error)) return;
      toast.error(
        error instanceof HttpError && error.status === 409
          ? 'You already have a tag with this name.'
          : "Couldn't create the tag. Try again.",
      );
    }
  };

  return (
    <div className='grid gap-2 p-4' data-testid='transaction-tags'>
      <p
        id={`tags-${transaction.id}`}
        className='text-body-small font-medium text-muted-foreground'
      >
        Tags
      </p>
      <ul aria-labelledby={`tags-${transaction.id}`} className='flex flex-wrap gap-2'>
        {transaction.tags.map((tag) => (
          <li key={tag.id} className='min-w-0'>
            <span className='inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-secondary pr-1 pl-3 text-body-small text-secondary-foreground max-sm:h-11 pointer-coarse:h-11'>
              <span className='truncate' title={tag.name}>
                {tag.name}
              </span>
              <button
                type='button'
                disabled={busy}
                aria-label={`Remove tag ${tag.name}`}
                onClick={() => void save(ids.filter((id) => id !== tag.id))}
                className='relative grid size-6 shrink-0 place-items-center rounded-full after:absolute after:-inset-2 hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50'
              >
                <X aria-hidden='true' className='size-3.5' />
              </button>
            </span>
          </li>
        ))}
        <li>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant='outline'
                size='sm'
                disabled={busy}
                className='h-8 rounded-full border-dashed font-normal max-sm:h-11 pointer-coarse:h-11'
              >
                <Plus aria-hidden='true' />
                Add tag
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align='start'
              className='w-64 p-0'
              onOpenAutoFocus={(event) => {
                if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
              }}
            >
              <TagPicker selectedIds={ids} onPick={toggle} onCreate={(name) => void create(name)} />
            </PopoverContent>
          </Popover>
        </li>
      </ul>
    </div>
  );
}
