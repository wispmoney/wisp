import {BANK_TRANSACTION_NOTE_MAX_LENGTH, type BankTransaction} from '@wisp/contracts';
import {Plus, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';

import {Layer} from '@/components/core/layer';
import {notice} from '@/components/core/notice';
import {CommitButton} from '@/components/shared/commit-button';
import {FIELD_SAVE_STATE_ROOM, FieldSaveState} from '@/components/shared/field-save-state';
import {PROPERTY_FIELD, PropertyList, PropertyRow} from '@/components/shared/property-list';
import {Button} from '@/components/ui/button';
import {fieldVariants} from '@/components/ui/field';
import {isReportedElsewhere, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useIsWritingTransaction} from '../api/transaction-writes';
import {useUpdateNote, useUpdateTransactionTags} from '../api/use-notes-and-tags';
import {resolveBankTransactionDisplayTitle} from '../utils/formatters';
import {FindOrAddTag} from './find-or-add-tag';
import {TagPill} from './tag-pill';

const COULD_NOT_SAVE = "Couldn't save the tags.";

export function BankTransactionNoteAndTags({transaction}: {transaction: BankTransaction}) {
  return (
    <PropertyList>
      <Note key={transaction.id} transaction={transaction} />
      <Tags transaction={transaction} />
    </PropertyList>
  );
}

function Note({transaction}: {transaction: BankTransaction}) {
  const {updateNote, isPending} = useUpdateNote();
  const saved = transaction.note ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const id = `note-${transaction.id}`;
  const typed = useRef<string | null>(null);
  const sending = useRef<string | null>(null);
  const stored = useRef(saved);
  useEffect(() => {
    stored.current = saved;
  }, [saved]);

  const save = useCallback(async () => {
    const sent = typed.current;
    if (sent === null) return;
    const next = sent.trim();
    if (next === sending.current) return;
    if (next !== (sending.current ?? stored.current)) {
      sending.current = next;
      try {
        await updateNote({id: transaction.id, note: next || null});
        setLastSaved(next);
      } catch (error) {
        if (!wasToasted(error)) notice.failure("Couldn't save the note. Try again.");
        return;
      } finally {
        if (sending.current === next) sending.current = null;
      }
    }
    if (typed.current?.trim() !== next) return;
    typed.current = null;
    setDraft(null);
  }, [updateNote, transaction.id]);
  useEffect(() => () => void save(), [save]);
  const saveState = () => {
    if (isPending) return 'saving';
    if (draft === null && lastSaved === saved) return 'saved';
    return 'idle';
  };

  return (
    <PropertyRow label='Note' htmlFor={id} align='start'>
      <div className={cn('relative', PROPERTY_FIELD)}>
        <textarea
          id={id}
          value={draft ?? saved}
          rows={1}
          maxLength={BANK_TRANSACTION_NOTE_MAX_LENGTH}
          placeholder='Add a note'
          aria-describedby={`${id}-status`}
          onChange={(event) => {
            const {value} = event.target;
            const edit = value === saved && sending.current === null ? null : value;
            typed.current = edit;
            setDraft(edit);
            setLastSaved(null);
          }}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save();
          }}
          className={cn(
            fieldVariants({variant: 'quiet'}),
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
  const isSaving = useIsWritingTransaction('tags', transaction.id);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [visit, setVisit] = useState(0);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = useRef({open, visit, draft});
  useEffect(() => {
    shown.current = {open, visit, draft};
    return () => {
      shown.current = {...shown.current, open: false};
    };
  }, [open, visit, draft]);
  const isShown = () => shown.current.open && shown.current.visit === visit;
  const saved = transaction.tags.map(({id}) => id);
  const latest = useRef<string[] | null>(null);

  const send = async (tagIds: string[]) => {
    latest.current = tagIds;
    try {
      await updateTransactionTags({id: transaction.id, tagIds});
    } finally {
      if (latest.current === tagIds) latest.current = null;
    }
  };
  const remove = async (tag: string) => {
    try {
      await send((latest.current ?? saved).filter((id) => id !== tag));
    } catch (error) {
      if (!isReportedElsewhere(error)) notice.failure("Couldn't save the tags. Try again.");
    }
  };
  const saveDraft = async (sent: string[]) => {
    setFailed(false);
    try {
      await send(sent);
      if (isShown() && shown.current.draft === sent) setOpen(false);
    } catch (error) {
      if (isReportedElsewhere(error)) return;
      if (isShown()) setFailed(true);
      else
        notice.failure(`${COULD_NOT_SAVE} Choose them again.`, {
          description: resolveBankTransactionDisplayTitle(transaction),
        });
    }
  };
  const openPicker = () => {
    setVisit((current) => current + 1);
    setDraft(null);
    setFailed(false);
    setOpen(true);
  };

  return (
    <PropertyRow label='Tags' align='start' data-testid='transaction-tags'>
      <ul aria-label='Tags' className='-ml-2.5 flex flex-wrap items-center gap-2'>
        {transaction.tags.map((tag) => (
          <li key={tag.id} className='min-w-0'>
            <TagPill tag={tag} size='field'>
              <button
                type='button'
                aria-label={`Remove tag ${tag.name}`}
                onClick={() => void remove(tag.id)}
                className='relative grid size-6 shrink-0 place-items-center rounded-full after:absolute after:-inset-2 hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-ring'
              >
                <X aria-hidden='true' className='size-3.5' />
              </button>
            </TagPill>
          </li>
        ))}
        <li>
          <Button
            ref={opener}
            variant='quiet'
            size='sm'
            className='h-8'
            aria-haspopup='dialog'
            aria-expanded={open}
            onClick={openPicker}
          >
            <Plus aria-hidden='true' className='-ml-0.75' />
            Add tag
          </Button>
          <Layer
            open={open}
            title='Tags'
            opener={() => opener.current}
            onClose={() => setOpen(false)}
            footer={
              <CommitButton
                busy={isSaving}
                disabled={draft === null}
                failure={failed ? COULD_NOT_SAVE : null}
                onClick={() => void saveDraft(draft!)}
              >
                {failed ? "Couldn't save · Try again" : 'Save tags'}
              </CommitButton>
            }
          >
            <FindOrAddTag
              key={visit}
              multiple
              value={draft ?? saved}
              onValueChange={setDraft}
              onCreated={({id}) => {
                if (shown.current.visit === visit)
                  setDraft((current) => [...(current ?? saved), id]);
              }}
              isShown={isShown}
              onUnseenFailure={(name, text) => notice.failure(text, {description: name})}
            />
          </Layer>
        </li>
      </ul>
    </PropertyRow>
  );
}
