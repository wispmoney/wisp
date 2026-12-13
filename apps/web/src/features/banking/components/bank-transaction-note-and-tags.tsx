import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction, type Tag} from '@wisp/contracts';
import {Plus, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {FIELD_SAVE_STATE_ROOM, FieldSaveState} from '@/components/shared/field-save-state';
import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {PROPERTY_FIELD, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {Button} from '@/components/ui/button';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {fieldVariants} from '@/components/ui/field';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {
  tagSaveFailure,
  useCreateTag,
  useUpdateNote,
  useUpdateTransactionTags,
} from '../api/use-notes-and-tags';
import {TagPicker} from './tag-picker';
import {TagPill} from './tag-pill';

/** The owner's note and tags on one transaction, in its details. */
export function BankTransactionNoteAndTags({transaction}: {transaction: BankTransaction}) {
  return (
    <PropertyList>
      <Note key={transaction.id} transaction={transaction} />
      <Tags transaction={transaction} />
    </PropertyList>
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
  const saveState = () => {
    if (isPending) return 'saving';
    if (status === 'saved' && draft.trim() === saved) return 'saved';
    return 'idle';
  };

  return (
    <PropertyRow label='Note' htmlFor={id} align='start'>
      <div className={cn('relative', PROPERTY_FIELD)}>
        <textarea
          id={id}
          value={draft}
          rows={1}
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
          className={cn(
            fieldVariants({variant: 'muted'}),
            'block field-sizing-content min-h-8 w-full resize-none py-1.25 text-base wrap-anywhere placeholder:text-body placeholder:text-muted-foreground max-md:placeholder:leading-6 max-sm:py-2.25 md:text-body pointer-coarse:py-2.25',
            FIELD_SAVE_STATE_ROOM,
          )}
        />
        <FieldSaveState id={`${id}-status`} state={saveState()} />
      </div>
    </PropertyRow>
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
      className='h-8 rounded-full border-0 bg-muted font-normal text-muted-foreground hover:bg-accent hover:text-foreground max-sm:h-11 pointer-coarse:h-11'
    >
      {/* Cancels the icon's own blank edge. */}
      <Plus aria-hidden='true' className='-ml-0.75' />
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
    <PropertyRow label='Tags' align='start' data-testid='transaction-tags'>
      {/* A pill's padding to the left, so its dot or icon lines up with the other rows' values. */}
      <ul aria-label='Tags' className='-ml-2.5 flex flex-wrap gap-2'>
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
    </PropertyRow>
  );
}
