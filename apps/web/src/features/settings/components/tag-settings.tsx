import {
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagColor,
  type TagWithCount,
  nextTagColor,
} from '@wisp/contracts';
import {ArrowDown, ArrowRight, Check, ChevronRight, CloudOff} from 'lucide-react';
import {useEffect, useId, useRef, useState} from 'react';
import {toast} from 'sonner';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {PropertyGroup} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertAction, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {Skeleton} from '@/components/ui/skeleton';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {
  tagSaveFailure,
  useCreateTag,
  useDeleteTag,
  useGetTags,
  useMergeTag,
  useTagChanging,
  useTransactionsWithBoth,
  useUpdateTag,
} from '@/features/banking/api/use-notes-and-tags';
import {ACCOUNT_TILE} from '@/features/banking/components/account-tiles';
import {TagPicker} from '@/features/banking/components/tag-picker';
import {TagDot, TagPill} from '@/features/banking/components/tag-pill';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';
import {TextBone} from '@/features/dashboard/components/loading';
import {HttpError, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {ConfirmActionDialog} from './session/confirm-action-dialog';
import {SettingsFormActions} from './settings-form';
import {useSettingsForm} from './use-settings-form';

const transactionCount = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

export function TagSettings() {
  const {tags, isError, error, refetch} = useGetTags();
  const form = useSettingsForm();

  const tagList = () => {
    if (isError && !tags)
      return (
        <LoadErrorState
          size='section'
          title="Couldn't load your tags"
          error={error}
          onRetry={refetch}
        />
      );
    if (!tags) return <Skeleton className='mt-2 h-14 w-full rounded-lg' />;
    if (tags.length === 0)
      return (
        <p className='py-3 text-body-small text-muted-foreground'>
          No tags yet. Create one here or from a transaction.
        </p>
      );
    return (
      <ul>
        {tags.map((tag) => (
          <li key={tag.id}>
            <TagRow tag={tag} hasOthers={tags.length > 1} />
          </li>
        ))}
      </ul>
    );
  };

  return (
    <PropertyGroup
      id='setting-tags'
      title='Your tags'
      description='Group transactions across categories, such as a trip or a renovation.'
      action={
        <TextAction
          className='-my-1 -mr-2 shrink-0 max-sm:-my-3 pointer-coarse:-my-3'
          onClick={(event) =>
            form.open({title: 'New tag', content: <TagCreateForm />}, event.currentTarget)
          }
        >
          New tag
        </TextAction>
      }
    >
      {tagList()}
    </PropertyGroup>
  );
}

/** A tag in the transaction-row shape: its colour, name and count. It opens the tag's edit form inside Settings. */
function TagRow({tag, hasOthers}: {tag: TagWithCount; hasOthers: boolean}) {
  const form = useSettingsForm();
  return (
    <button
      type='button'
      onClick={(event) =>
        form.open(
          {
            title: 'Edit tag',
            content: <TagEditForm tag={tag} hasOthers={hasOthers} row={event.currentTarget} />,
          },
          event.currentTarget,
        )
      }
      className='flex min-h-14 w-full touch-manipulation items-center gap-3 border-b border-border/60 py-2 text-left transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      <span aria-hidden='true' className={ACCOUNT_TILE}>
        <TagDot color={tag.color} className='size-2.5' />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-body wrap-anywhere'>{tag.name}</span>
        <span className='block text-body-small text-muted-foreground'>
          {transactionCount(tag.transactionCount)}
        </span>
      </span>
      <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-faint' />
    </button>
  );
}

/** Whether the form that ran a request is still open, so a failure can show there or, once it closed, as a toast. */
function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

function TagCreateForm() {
  const form = useSettingsForm();
  const mounted = useMounted();
  const {tags} = useGetTags();
  const {createTag, isPending} = useCreateTag();
  const [name, setName] = useState('');
  const [chosenColor, setChosenColor] = useState<TagColor>();
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const color = chosenColor ?? nextTagColor(tags?.map((tag) => tag.color) ?? []);

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameProblem('Enter a name.');
      return;
    }
    setFailure(null);
    // The tag list read again after the save would move an unchosen colour while the form is still open.
    setChosenColor(color);
    try {
      await createTag({name: trimmed, color});
      form.close();
    } catch (error) {
      const message = tagSaveFailure(error, "Couldn't create the tag. Try again.");
      if (!message) return;
      if (!mounted.current) toast.error(message);
      else if (error instanceof HttpError && error.status === 409) setNameProblem(message);
      else setFailure(message);
    }
  };

  return (
    <form
      className='grid gap-4'
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      {failure && <FailureAlert>{failure}</FailureAlert>}
      <NameField
        value={name}
        disabled={isPending}
        problem={nameProblem}
        onChange={(next) => {
          setName(next);
          setNameProblem(null);
        }}
      />
      <ColorChoice value={color} disabled={isPending} onChange={setChosenColor} />
      <SettingsFormActions>
        <Button type='submit' disabled={isPending}>
          {isPending ? <PendingLabel>Creating…</PendingLabel> : 'Create tag'}
        </Button>
        <Button variant='outline' type='button' onClick={form.close}>
          {isPending ? 'Close' : 'Cancel'}
        </Button>
      </SettingsFormActions>
    </form>
  );
}

function TagEditForm({
  tag,
  hasOthers,
  row,
}: {
  tag: TagWithCount;
  hasOthers: boolean;
  /** The tag's row, which takes focus back when a merge opened from here closes. */
  row: HTMLElement;
}) {
  const form = useSettingsForm();
  const mounted = useMounted();
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState<TagColor>(tag.color);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const {updateTag} = useUpdateTag();
  const isSaving = useTagChanging(tag.id, 'update');
  const isDeleting = useTagChanging(tag.id, 'delete');
  const {deleteTag} = useDeleteTag();
  const busy = useTagChanging(tag.id);
  const {tags} = useGetTags();
  const saved = tags?.find(({id}) => id === tag.id);
  const gone = tags !== undefined && !saved;
  // Opened while an earlier change ran, the form shows that change's result once it ends.
  // What the fields started from: only a field changed from it is sent, so a change made elsewhere stays.
  const [base, setBase] = useState({name: tag.name, color: tag.color});
  const [waiting, setWaiting] = useState(busy);
  if (waiting && !busy) {
    setWaiting(false);
    if (saved) {
      setName(saved.name);
      setColor(saved.color);
      setBase({name: saved.name, color: saved.color});
    }
  }

  // A merge or deletion from a form closed while it ran removes the tag this one opened again.
  useEffect(() => {
    if (gone) form.close();
  }, [gone, form]);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameProblem('Enter a name.');
      return;
    }
    const renamed = trimmed !== base.name;
    const recoloured = color !== base.color;
    if (!renamed && !recoloured) {
      form.close();
      return;
    }
    setFailure(null);
    try {
      await updateTag({id: tag.id, ...(renamed && {name: trimmed}), ...(recoloured && {color})});
      form.close();
    } catch (error) {
      const message = tagSaveFailure(error, "Couldn't save the tag. Try again.");
      if (!message) return;
      if (!mounted.current) toast.error(message);
      else if (error instanceof HttpError && error.status === 409) setNameProblem(message);
      else setFailure(message);
    }
  };

  const remove = async () => {
    await deleteTag(tag.id);
    form.close();
    toast.success(`Deleted ${tag.name}`);
  };

  return (
    <div className='grid gap-6'>
      <form
        className='grid gap-4'
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className='text-body-small text-muted-foreground'>
          On {transactionCount(tag.transactionCount)}.
        </p>
        {failure && <FailureAlert>{failure}</FailureAlert>}
        <NameField
          value={name}
          disabled={busy}
          problem={nameProblem}
          onChange={(next) => {
            setName(next);
            setNameProblem(null);
          }}
        />
        <ColorChoice value={color} disabled={busy} onChange={setColor} />
        {/* Leaving while a save runs is allowed: a toast reports a failure. */}
        <SettingsFormActions>
          <Button type='submit' disabled={busy}>
            {isSaving ? <PendingLabel>Saving…</PendingLabel> : 'Save'}
          </Button>
          <Button variant='outline' type='button' onClick={form.close}>
            {isSaving ? 'Close' : 'Cancel'}
          </Button>
        </SettingsFormActions>
      </form>
      <div className='flex flex-wrap gap-x-2 border-t border-border/60 pt-3'>
        {hasOthers && (
          <Button
            variant='ghost'
            className='-ml-3'
            disabled={busy}
            onClick={() =>
              form.open({title: 'Merge tag', content: <TagMergeForm tag={tag} />}, row)
            }
          >
            Merge into another tag
          </Button>
        )}
        <ConfirmActionDialog
          trigger={
            <Button
              variant='destructiveGhost'
              className={cn(!hasOthers && '-ml-3')}
              disabled={busy}
            >
              Delete tag
            </Button>
          }
          title='Delete tag'
          description={
            <>
              Delete <span className='wrap-anywhere text-foreground'>{tag.name}</span>? Wisp removes
              it from {transactionCount(tag.transactionCount)}. This can&apos;t be undone.
            </>
          }
          confirmLabel='Delete tag'
          pendingLabel='Deleting…'
          confirmVariant='destructive'
          confirmTestId='delete-tag-confirm'
          isPending={isDeleting}
          onConfirm={remove}
          failureMessage="Couldn't delete the tag. Try again."
        />
      </div>
    </div>
  );
}

function mergedTransactionCount(
  tag: TagWithCount,
  target: TagWithCount | null,
  overlapCount: number | undefined,
) {
  if (!target) return undefined;
  if (tag.transactionCount === 0) return target.transactionCount;
  if (overlapCount === undefined) return undefined;
  return target.transactionCount + tag.transactionCount - overlapCount;
}

/** Picks the tag to keep, then shows what the merge does before it runs. */
function TagMergeForm({tag}: {tag: TagWithCount}) {
  const form = useSettingsForm();
  const mounted = useMounted();
  const [target, setTarget] = useState<TagWithCount | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const {mergeTag} = useMergeTag();
  const isMerging = useTagChanging(tag.id, 'merge');
  const busy = useTagChanging(tag.id);
  const overlap = useTransactionsWithBoth(
    target && tag.transactionCount > 0 ? [tag, target] : null,
  );
  const mergedCount = mergedTransactionCount(tag, target, overlap.count);

  const merge = async (into: TagWithCount) => {
    setFailure(null);
    try {
      await mergeTag({id: tag.id, intoTagId: into.id});
      form.close();
      toast.success(`Merged ${tag.name} into ${into.name}`);
    } catch (error) {
      if (wasToasted(error)) return;
      const message = "Couldn't merge the tags. Try again.";
      if (mounted.current) setFailure(message);
      else toast.error(message);
    }
  };

  if (!target)
    return (
      <div className='grid gap-4'>
        <p className='text-body-small text-muted-foreground'>
          Choose the tag to merge <span className='wrap-anywhere text-foreground'>{tag.name}</span>{' '}
          into. It keeps its name and colour.
        </p>
        <div className='rounded-md border'>
          <TagPicker excludeId={tag.id} onPick={setTarget} />
        </div>
      </div>
    );

  return (
    <div className='grid grid-cols-1 gap-4'>
      {failure && <FailureAlert>{failure}</FailureAlert>}
      {overlap.error && !wasToasted(overlap.error) && (
        <Alert role='alert' variant='destructive'>
          <CloudOff aria-hidden='true' />
          <AlertDescription>
            Couldn&apos;t count the transactions that have both tags. You can still merge.
          </AlertDescription>
          <AlertAction>
            <Button variant='outline' size='sm' onClick={() => void overlap.refetch()}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      )}
      <div className='grid grid-cols-1 gap-1 rounded-lg border p-1'>
        <div className='flex items-center gap-3 rounded-md px-3 py-2.5'>
          <TagPill tag={tag} size='field' />
          <span className='ml-auto shrink-0 text-body-small text-muted-foreground'>Deleted</span>
        </div>
        <div className='flex justify-center text-muted-foreground'>
          <ArrowDown aria-hidden='true' className='size-4' />
        </div>
        <div className='flex flex-wrap items-center gap-3 rounded-md bg-muted px-3 py-2.5'>
          <TagPill tag={target} size='field' />
          <span
            data-testid='merge-count'
            className='ml-auto flex items-center gap-1.5 numeric text-body-small'
          >
            {mergedCount === undefined && !overlap.isLoading ? (
              transactionCount(target.transactionCount)
            ) : (
              <>
                <span className='text-muted-foreground'>
                  {target.transactionCount.toLocaleString()}
                </span>
                <ArrowRight aria-hidden='true' className='size-3.5 text-muted-foreground' />
                <span className='sr-only'> to </span>
                {mergedCount === undefined ? (
                  <TextBone className='w-[7em]' />
                ) : (
                  <span className='font-medium'>{transactionCount(mergedCount)}</span>
                )}
              </>
            )}
          </span>
        </div>
      </div>
      <div className='grid gap-1 text-body-small text-muted-foreground'>
        {tag.transactionCount > 0 && (
          <p>
            {transactionCount(tag.transactionCount)} {tag.transactionCount === 1 ? 'gets' : 'get'}{' '}
            <span className='wrap-anywhere text-foreground'>{target.name}</span>
            {overlap.isLoading ? (
              <>
                {' '}
                <TextBone className='w-[9em]' />
              </>
            ) : (
              !!overlap.count && <>, {overlap.count.toLocaleString()} already have it</>
            )}
            .
          </p>
        )}
        <p>
          <span className='wrap-anywhere text-foreground'>{tag.name}</span> is deleted. This
          can&apos;t be undone.
        </p>
      </div>
      {/* Leaving while a merge runs is allowed: a toast reports a failure. */}
      <SettingsFormActions>
        <Button
          disabled={busy || overlap.isLoading}
          onClick={() => void merge(target)}
          className='min-w-0'
        >
          {isMerging ? (
            <PendingLabel>Merging…</PendingLabel>
          ) : (
            <span className='truncate'>Merge into {target.name}</span>
          )}
        </Button>
        <Button
          variant='outline'
          disabled={isMerging}
          onClick={() => {
            setFailure(null);
            setTarget(null);
          }}
        >
          Choose another tag
        </Button>
      </SettingsFormActions>
    </div>
  );
}

function NameField({
  value,
  disabled,
  problem,
  onChange,
}: {
  value: string;
  disabled: boolean;
  problem: string | null;
  onChange: (name: string) => void;
}) {
  const inputId = useId();
  return (
    <div className='grid gap-2'>
      <label htmlFor={inputId} className='text-body-small font-medium'>
        Name
      </label>
      <Input
        id={inputId}
        value={value}
        maxLength={TAG_NAME_MAX_LENGTH}
        autoFocus
        disabled={disabled}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${inputId}-problem` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {problem && (
        <FieldError id={`${inputId}-problem`} role='alert'>
          {problem}
        </FieldError>
      )}
    </div>
  );
}

function ColorChoice({
  value,
  disabled,
  onChange,
}: {
  value: TagColor;
  disabled: boolean;
  onChange: (color: TagColor) => void;
}) {
  const labelId = useId();
  return (
    <div className='grid gap-2'>
      <p id={labelId} className='text-body-small font-medium'>
        Colour
      </p>
      <ToggleGroup
        type='single'
        aria-labelledby={labelId}
        value={value}
        disabled={disabled}
        // Choosing the chosen colour again would clear the choice; a tag always has one.
        onValueChange={(next) => next && onChange(next as TagColor)}
        className='w-full flex-nowrap gap-0'
      >
        {TAG_COLORS.map((color) => (
          <ToggleGroupItem
            key={color}
            value={color}
            aria-label={TAG_COLOR_META[color].label}
            className='h-11 min-w-0 flex-1 rounded-full p-0 data-[state=on]:bg-transparent sm:h-10'
          >
            <span
              className={cn(
                'grid aspect-square w-[calc(100%-(--spacing(2)))] max-w-8 place-items-center rounded-full bg-(--tag) text-on-tag ring-offset-2 ring-offset-background in-data-[state=on]:ring-2 in-data-[state=on]:ring-primary max-[359px]:max-w-7 sm:max-w-7',
                TAG_COLOR_META[color].className,
              )}
            >
              {value === color && <Check aria-hidden='true' className='size-3.5' strokeWidth={3} />}
            </span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
