import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction, type Tag} from '@wisp/contracts';
import {Plus, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {Button} from '@/components/ui/button';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {wasToasted} from '@/utils/api';

import {
  tagSaveFailure,
  useCreateTag,
  useUpdateNote,
  useUpdateTransactionTags,
} from '../api/use-notes-and-tags';
import {PickerSheetContent} from './picker-sheet-content';
import {TagPicker} from './tag-picker';
import {TagPill} from './tag-pill';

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
  const saveStatus = () => {
    if (isPending) return 'Saving…';
    if (status === 'saved' && draft.trim() === saved) return 'Saved';
    return '';
  };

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
          {saveStatus()}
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
  const {updateTransactionTags} = useUpdateTransactionTags();
  const {createTag} = useCreateTag();
  const [open, setOpen] = useState(false);
  const phone = useIsMobile();
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));
  // Picks in the sheet can come faster than a save returns: each save sends the whole
  // list, so it builds on the last pick and saves run one at a time, in order.
  const [wanted, setWanted] = useState<string[] | null>(null);
  const latest = useRef<string[] | null>(null);
  const queue = useRef(Promise.resolve());
  const ids = wanted ?? transaction.tags.map(({id}) => id);
  const current = () => latest.current ?? transaction.tags.map(({id}) => id);

  const save = (tagIds: string[]) => {
    latest.current = tagIds;
    setWanted(tagIds);
    queue.current = queue.current.then(async () => {
      try {
        await updateTransactionTags({id: transaction.id, tagIds});
      } catch (error) {
        if (!wasToasted(error)) toast.error("Couldn't save the tags. Try again.");
      }
      if (latest.current === tagIds) {
        latest.current = null;
        setWanted(null);
      }
    });
    return queue.current;
  };
  const toggle = (tag: Tag) => {
    const now = current();
    void save(now.includes(tag.id) ? now.filter((id) => id !== tag.id) : [...now, tag.id]);
  };
  const create = async (name: string) => {
    try {
      const tag = await createTag({name});
      await save([...current(), tag.id]);
    } catch (error) {
      const failure = tagSaveFailure(error, "Couldn't create the tag. Try again.");
      if (failure) toast.error(failure);
    }
  };

  const trigger = (
    <Button
      variant='outline'
      size='sm'
      className='h-8 rounded-full border-dashed font-normal max-sm:h-11 pointer-coarse:h-11'
    >
      <Plus aria-hidden='true' />
      Add tag
    </Button>
  );
  const picker = (sheet: boolean) => (
    <TagPicker
      selectedIds={ids}
      onPick={toggle}
      onCreate={(name) => void create(name)}
      sheet={sheet}
    />
  );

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
            <TagPill tag={tag} size='field'>
              <button
                type='button'
                aria-label={`Remove tag ${tag.name}`}
                onClick={() => void save(current().filter((id) => id !== tag.id))}
                className='relative grid size-6 shrink-0 place-items-center rounded-full after:absolute after:-inset-2 hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-ring'
              >
                <X aria-hidden='true' className='size-3.5' />
              </button>
            </TagPill>
          </li>
        ))}
        <li>
          {phone ? (
            <Drawer open={open} onOpenChange={setOpen}>
              <DrawerTrigger asChild>{trigger}</DrawerTrigger>
              <PickerSheetContent
                ref={escapeRef}
                onEscapeKeyDown={escapeToTopmost}
                data-testid='add-tag-sheet'
                title='Tags'
                description='Choose the tags for this transaction, or create one'
              >
                <div className='flex h-[78dvh] min-h-0 flex-col'>
                  <div className='flex min-h-0 flex-1 flex-col'>{picker(true)}</div>
                  <div className='border-t p-3'>
                    <Button className='h-11 w-full' onClick={() => setOpen(false)}>
                      Done
                    </Button>
                  </div>
                </div>
              </PickerSheetContent>
            </Drawer>
          ) : (
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>{trigger}</PopoverTrigger>
              <PopoverContent
                align='start'
                className='w-72 p-0'
                onOpenAutoFocus={(event) => {
                  if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
                }}
              >
                {picker(false)}
              </PopoverContent>
            </Popover>
          )}
        </li>
      </ul>
    </div>
  );
}
