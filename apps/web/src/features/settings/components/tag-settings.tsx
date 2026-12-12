import {
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagColor,
  type TagWithCount,
  nextTagColor,
} from '@wisp/contracts';
import {Check, ChevronRight, CloudOff} from 'lucide-react';
import {type ReactNode, useEffect, useId, useRef, useState} from 'react';
import {toast} from 'sonner';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {PickerTrigger} from '@/components/shared/picker-trigger';
import {PropertyList, PropertyRow} from '@/components/shared/property-list';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertAction, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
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
import {TagDot} from '@/features/banking/components/tag-pill';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';
import {TextBone} from '@/features/dashboard/components/loading';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useKnownSize} from '@/hooks/use-known-size';
import {HttpError, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {ListBones} from './list-bones';
import {ScrollingGroup} from './pinned-settings';
import {ConfirmActionDialog} from './session/confirm-action-dialog';
import {SettingsFormActions} from './settings-form';
import {useSettingsForm} from './use-settings-form';

const transactionCount = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

const NO_TAGS = 'No tags yet. Create one here or from a transaction.';

export function TagSettings() {
  const {tags, isError, error, refetch} = useGetTags();
  const size = useKnownSize('tags', tags?.length);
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
    if (!tags) return <ListBones label='Loading tags' size={size} empty={NO_TAGS} />;
    if (tags.length === 0)
      return <p className='py-3 text-body-small text-muted-foreground'>{NO_TAGS}</p>;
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
    <ScrollingGroup
      title='Your tags'
      description='Group transactions that belong together, such as a trip or a renovation.'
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
    </ScrollingGroup>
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
  const isMobile = useIsMobile();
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
        {failure && <FailureAlert>{failure}</FailureAlert>}
        <NameField
          // It opens for its colour, merge and delete too, so phones keep the keyboard down until the name is tapped.
          autoFocus={!isMobile}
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
      <ul className='border-t border-border/60'>
        {hasOthers && (
          <TagActionRow label='Merge into another tag'>
            <TextAction
              className='-mr-2 shrink-0'
              aria-label='Merge into another tag'
              disabled={busy}
              onClick={() =>
                form.open({title: 'Merge tag', content: <TagMergeForm tag={tag} />}, row)
              }
            >
              Merge
            </TextAction>
          </TagActionRow>
        )}
        <TagActionRow label='Delete tag'>
          <ConfirmActionDialog
            trigger={
              <Button
                variant='destructiveGhost'
                size='sm'
                className='-mr-2 shrink-0 px-2 font-normal'
                aria-label='Delete tag'
                disabled={busy}
              >
                Delete
              </Button>
            }
            title='Delete tag'
            description={
              <>
                Delete <span className='wrap-anywhere text-foreground'>{tag.name}</span>?{' '}
                {tag.transactionCount > 0
                  ? `Wisp removes it from ${transactionCount(tag.transactionCount)}.`
                  : 'No transactions have it.'}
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
        </TagActionRow>
      </ul>
    </div>
  );
}

function TagActionRow({label, children}: {label: string; children: ReactNode}) {
  return (
    <li className='flex min-h-11 items-center gap-3 border-b border-border/60 py-1.5'>
      <span className='min-w-0 flex-1 text-body'>{label}</span>
      {children}
    </li>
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

/** A field's own inset, so plain values start level with the text in the field between them. */
const LIKE_FIELD = 'border border-transparent px-3';

/** Picks the tag to keep and shows what the merge does before it runs. */
function TagMergeForm({tag}: {tag: TagWithCount}) {
  const form = useSettingsForm();
  const mounted = useMounted();
  const [target, setTarget] = useState<TagWithCount | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const {mergeTag} = useMergeTag();
  const isMerging = useTagChanging(tag.id, 'merge');
  const busy = useTagChanging(tag.id);
  const overlap = useTransactionsWithBoth(
    target && tag.transactionCount > 0 ? [tag, target] : null,
  );
  const mergedCount = mergedTransactionCount(tag, target, overlap.count);
  const problemId = useId();

  const merge = async () => {
    if (!target) {
      setTargetMissing(true);
      return;
    }
    setFailure(null);
    try {
      await mergeTag({id: tag.id, intoTagId: target.id});
      form.close();
      toast.success(`Merged ${tag.name} into ${target.name}`);
    } catch (error) {
      if (wasToasted(error)) return;
      const message = "Couldn't merge the tags. Try again.";
      if (mounted.current) setFailure(message);
      else toast.error(message);
    }
  };

  const result = () => {
    if (!target)
      return (
        <span className={cn(LIKE_FIELD, 'text-muted-foreground')}>
          Choose a tag to see the result.
        </span>
      );
    return (
      <TagWithTransactions tag={target}>
        {overlap.isLoading ? (
          <TextBone className='w-[7em]' />
        ) : (
          mergedCount !== undefined && transactionCount(mergedCount)
        )}
      </TagWithTransactions>
    );
  };

  return (
    <form
      className='grid grid-cols-1 gap-4'
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void merge();
      }}
    >
      {failure && <FailureAlert>{failure}</FailureAlert>}
      {overlap.error && !wasToasted(overlap.error) && (
        <Alert role='alert' variant='destructive'>
          <CloudOff aria-hidden='true' />
          <AlertDescription>
            Couldn&apos;t count the transactions that have both tags. You can still merge.
          </AlertDescription>
          <AlertAction>
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => void overlap.refetch()}
            >
              Try again
            </Button>
          </AlertAction>
        </Alert>
      )}
      <PropertyList>
        <PropertyRow label='Tag'>
          <TagWithTransactions tag={tag}>
            {transactionCount(tag.transactionCount)}
          </TagWithTransactions>
        </PropertyRow>
        <MergeTargetRow
          excludeId={tag.id}
          target={target}
          busy={busy}
          problemId={targetMissing ? problemId : undefined}
          onPick={(next) => {
            setTarget(next);
            setTargetMissing(false);
            setFailure(null);
          }}
        />
        <PropertyRow label='Result' data-testid='merge-result'>
          {result()}
        </PropertyRow>
      </PropertyList>
      <p className='text-body-small text-muted-foreground'>
        {!!overlap.count && (
          <>
            {transactionCount(overlap.count)} {overlap.count === 1 ? 'has' : 'have'} both tags.{' '}
          </>
        )}
        <span className='wrap-anywhere text-foreground'>{tag.name}</span> will be deleted.
      </p>
      {/* Leaving while a merge runs is allowed: a toast reports a failure. */}
      <SettingsFormActions>
        <Button type='submit' disabled={busy || overlap.isLoading}>
          {isMerging ? <PendingLabel>Merging…</PendingLabel> : 'Merge tag'}
        </Button>
        <Button variant='outline' type='button' onClick={form.close}>
          {isMerging ? 'Close' : 'Cancel'}
        </Button>
      </SettingsFormActions>
    </form>
  );
}

function TagWithTransactions({tag, children}: {tag: TagWithCount; children: ReactNode}) {
  return (
    <span className={cn(LIKE_FIELD, 'flex min-w-0 flex-wrap items-center gap-x-3')}>
      <span className='flex max-w-full min-w-0 items-center gap-2'>
        <TagDot color={tag.color} className='size-2.5' />
        <span className='min-w-0 wrap-anywhere'>{tag.name}</span>
      </span>
      <span className='ml-auto min-w-0 text-right numeric text-body-small text-muted-foreground'>
        {children}
      </span>
    </span>
  );
}

/** The tag a merge keeps: its field opens the tags as a dropdown on desktop and a sheet on phones. */
function MergeTargetRow({
  excludeId,
  target,
  busy,
  problemId,
  onPick,
}: {
  excludeId: string;
  target: TagWithCount | null;
  busy: boolean;
  /** Set while the form was sent without a tag: the id its message takes. */
  problemId?: string;
  onPick: (tag: TagWithCount) => void;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => setOpen(false));
  const fieldId = useId();
  const pick = (next: TagWithCount) => {
    setOpen(false);
    onPick(next);
  };
  const trigger = (
    <PickerTrigger
      id={fieldId}
      aria-expanded={open}
      aria-invalid={problemId ? true : undefined}
      aria-describedby={problemId}
      busy={busy}
      className='w-full max-sm:h-11 pointer-coarse:h-11'
    >
      {target ? (
        <span className='flex min-w-0 items-center gap-2'>
          <TagDot color={target.color} className='size-2.5' />
          <span className='truncate'>{target.name}</span>
        </span>
      ) : (
        <span className='truncate text-muted-foreground'>Choose a tag</span>
      )}
    </PickerTrigger>
  );

  return (
    <PropertyRow label='Merge into' htmlFor={fieldId} align='start'>
      {isMobile ? (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerTrigger asChild>{trigger}</DrawerTrigger>
          <PickerSheetContent
            ref={escapeRef}
            onEscapeKeyDown={escapeToTopmost}
            title='Merge into'
            description='Choose the tag to keep'
            // Phones keep the keyboard down until the search is tapped.
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <div className='flex h-[78dvh] min-h-0 flex-col'>
              <TagPicker excludeId={excludeId} onPick={pick} sheet />
            </div>
          </PickerSheetContent>
        </Drawer>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            ref={escapeRef}
            onEscapeKeyDown={escapeToTopmost}
            align='start'
            aria-label='Merge into'
            className='w-(--radix-popover-trigger-width) min-w-64 p-0'
          >
            <TagPicker excludeId={excludeId} onPick={pick} />
          </PopoverContent>
        </Popover>
      )}
      {problemId && (
        <FieldError id={problemId} role='alert' className='mt-1.5'>
          Choose a tag.
        </FieldError>
      )}
    </PropertyRow>
  );
}

function NameField({
  value,
  autoFocus = true,
  disabled,
  problem,
  onChange,
}: {
  value: string;
  autoFocus?: boolean;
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
        autoFocus={autoFocus}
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
        className='w-full flex-nowrap gap-0 sm:-ml-1.5 sm:w-fit'
      >
        {TAG_COLORS.map((color) => (
          <ToggleGroupItem
            key={color}
            value={color}
            aria-label={TAG_COLOR_META[color].label}
            className='group/colour h-11 min-w-0 flex-1 rounded-full p-0 hover:bg-transparent focus-visible:outline-none data-[state=on]:bg-transparent sm:size-10 sm:flex-none'
          >
            <span
              className={cn(
                'grid aspect-square w-[calc(100%-(--spacing(2)))] max-w-8 place-items-center rounded-full bg-(--tag) text-on-tag ring-offset-2 ring-offset-background outline-offset-4 outline-ring transition-shadow group-hover/colour:ring-2 group-hover/colour:ring-input group-focus-visible/colour:outline-2 group-data-[state=on]/colour:ring-2 group-data-[state=on]/colour:ring-primary max-[359px]:max-w-7 sm:max-w-7',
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
