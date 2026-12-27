import {
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagColor,
  type TagWithCount,
  nextTagColor,
} from '@wisp/contracts';
import {Check, ChevronRight, CloudOff} from 'lucide-react';
import {type ReactNode, useCallback, useEffect, useId, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {notice} from '@/components/core/notice';
import {SelectField} from '@/components/core/select-field';
import {ListBones} from '@/components/shared/list-bones';
import {TextBone} from '@/components/shared/loading';
import {PendingLabel} from '@/components/shared/pending-label';
import {PropertyList, PropertyRow} from '@/components/shared/property-list';
import {ScrollingGroup} from '@/components/shared/scrolling-group';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertAction, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {FieldError} from '@/components/ui/field-error';
import {Input} from '@/components/ui/input';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {
  tagNameTaken,
  tagSaveFailure,
  useCreateTag,
  useDeleteTag,
  useGetTags,
  useMergeTag,
  useTagChanging,
  useTransactionsWithBoth,
  useUpdateTag,
} from '@/features/banking/api/use-notes-and-tags';
import {useTagOptions} from '@/features/banking/api/use-tag-options';
import {ACCOUNT_TILE} from '@/features/banking/components/account-tiles';
import {TagDot} from '@/features/banking/components/tag-pill';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useKnownSize} from '@/hooks/use-known-size';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {ConfirmActionDialog} from './session/confirm-action-dialog';
import {SettingsFormActions} from './settings-form-actions';
import {useFormFailure} from './use-form-failure';
import {useOpenSettingsForm, useSettingsForm, useStepBack} from './use-settings-form';

const transactionCount = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

const CREATE_FAILED = "Couldn't create the tag. Try again.";
const SAVE_FAILED = "Couldn't save the tag. Try again.";
const MERGE_FAILED = "Couldn't merge the tags. Try again.";
const NO_TAGS = 'No tags yet. Create one here or from a transaction.';

export function TagSettings() {
  const {tags, isError, error, refetch} = useGetTags();
  const size = useKnownSize('tags', tags?.length);
  const openForm = useOpenSettingsForm();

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
            <TagRow tag={tag} />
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
        <TextAction onClick={(event) => openForm({form: 'new-tag'}, event.currentTarget)}>
          New tag
        </TextAction>
      }
    >
      {tagList()}
    </ScrollingGroup>
  );
}

function TagRow({tag}: {tag: TagWithCount}) {
  const openForm = useOpenSettingsForm();
  return (
    <button
      type='button'
      onClick={(event) => openForm({form: 'edit-tag', tag: tag.id}, event.currentTarget)}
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

export function TagOfForm({
  id,
  children,
}: {
  id: string | undefined;
  children: (tag: TagWithCount, hasOthers: boolean) => ReactNode;
}) {
  const {close} = useSettingsForm();
  const {tags, ...read} = useGetTags();
  const failure = useHeldFailure({...read, data: tags});
  const found = tags?.find((tag) => tag.id === id);
  const [opened, setOpened] = useState(found);
  if (found && !opened) setOpened(found);
  const isUnknown = tags !== undefined && !opened;
  useEffect(() => {
    if (isUnknown) close();
  }, [close, isUnknown]);
  if (opened) return children(opened, (tags?.length ?? 0) > 1);
  if (failure) return <FailedLoad title="Couldn't load the tag" titleAs='h3' failure={failure} />;
  return <ListBones label='Loading the tag' size={2} empty='' />;
}

function useTagFailure(message: string, entered: unknown) {
  const {isLive} = useSettingsForm();
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const textOf = useCallback(
    (error: unknown) => tagSaveFailure(error, message) ?? message,
    [message],
  );
  const {attempt: attemptAt, ...failure} = useFormFailure(message, entered, textOf);
  const attempt = () => {
    const report = attemptAt();
    return (error: unknown) => {
      if (tagNameTaken(error) && isLive()) setNameProblem(textOf(error));
      else report(error);
    };
  };
  return {...failure, attempt, nameProblem, setNameProblem};
}

export function TagCreateForm() {
  const form = useSettingsForm();
  const {tags} = useGetTags();
  const {createTag, isPending} = useCreateTag({failsInPlace: true});
  const [name, setName] = useState('');
  const [chosenColor, setChosenColor] = useState<TagColor>();
  const color = chosenColor ?? nextTagColor(tags?.map((tag) => tag.color) ?? []);
  const {nameProblem, setNameProblem, ...failure} = useTagFailure(CREATE_FAILED, [
    name,
    chosenColor,
  ]);

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameProblem('Enter a name.');
      return;
    }
    const reportFailure = failure.attempt();
    setChosenColor(color);
    try {
      await createTag({name: trimmed, color});
      form.close();
    } catch (error) {
      reportFailure(error);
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
      <SettingsFormActions failure={failure.inPlace}>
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

export function TagEditForm({tag, hasOthers}: {tag: TagWithCount; hasOthers: boolean}) {
  const form = useSettingsForm();
  const openForm = useOpenSettingsForm();
  const isMobile = useIsMobile();
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState<TagColor>(tag.color);
  const {nameProblem, setNameProblem, ...failure} = useTagFailure(SAVE_FAILED, [name, color]);
  const {updateTag} = useUpdateTag();
  const isSaving = useTagChanging(tag.id, 'update');
  const isDeleting = useTagChanging(tag.id, 'delete');
  const {deleteTag} = useDeleteTag();
  const busy = useTagChanging(tag.id);
  const {tags} = useGetTags();
  const saved = tags?.find(({id}) => id === tag.id);
  const gone = tags !== undefined && !saved;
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

  useEffect(() => {
    if (gone) form.close();
  }, [gone, form]);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameProblem('Enter a name.');
      return;
    }
    const renamed = failure.mayHaveSaved() || trimmed !== base.name;
    const recoloured = failure.mayHaveSaved() || color !== base.color;
    if (!renamed && !recoloured) {
      form.close();
      return;
    }
    const reportFailure = failure.attempt();
    try {
      await updateTag({id: tag.id, ...(renamed && {name: trimmed}), ...(recoloured && {color})});
      form.close();
    } catch (error) {
      reportFailure(error);
    }
  };

  const remove = async () => {
    await deleteTag(tag.id);
    form.close();
    notice(`Deleted ${tag.name}`);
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
        <NameField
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
        <SettingsFormActions failure={failure.inPlace}>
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
              onClick={() => openForm({form: 'merge-tag', tag: tag.id})}
            >
              Merge
            </TextAction>
          </TagActionRow>
        )}
        <TagActionRow label='Delete tag'>
          <ConfirmActionDialog
            trigger={(open) => (
              <TextAction
                destructive
                className='-mr-2 shrink-0'
                aria-label='Delete tag'
                disabled={busy}
                onClick={open}
              >
                Delete
              </TextAction>
            )}
            title='Delete tag'
            description={
              <>
                Delete <span className='wrap-anywhere text-ink'>{tag.name}</span>?{' '}
                {tag.transactionCount > 0
                  ? `It will be removed from ${transactionCount(tag.transactionCount)}.`
                  : 'No transactions have it.'}
              </>
            }
            confirmLabel='Delete tag'
            pendingLabel='Deleting…'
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

const LIKE_FIELD = 'border border-transparent px-3';

export function TagMergeForm({tag}: {tag: TagWithCount}) {
  const form = useSettingsForm();
  const openForm = useOpenSettingsForm();
  useStepBack(() => openForm({form: 'edit-tag', tag: tag.id}));
  const {tags, options} = useTagOptions();
  const [target, setTarget] = useState<TagWithCount | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const failure = useFormFailure(MERGE_FAILED, target?.id);
  const {mergeTag, tagsReads} = useMergeTag();
  const isMerging = useTagChanging(tag.id, 'merge');
  const busy = useTagChanging(tag.id);
  const overlap = useTransactionsWithBoth(
    target && tag.transactionCount > 0 ? [tag, target] : null,
  );
  const mergedCount = mergedTransactionCount(tag, target, overlap.count);

  const {close, isLive} = form;
  const finish = useCallback(
    (into: TagWithCount) => {
      close();
      notice(`Merged ${tag.name} into ${into.name}`);
    },
    [close, tag.name],
  );
  const [unconfirmed, setUnconfirmed] = useState<{into: TagWithCount; reads?: number}>();
  const isGone = tags !== undefined && !tags.some(({id}) => id === tag.id);
  useEffect(() => {
    if (isGone && !isMerging && unconfirmed && isLive()) finish(unconfirmed.into);
  }, [finish, isGone, isLive, isMerging, unconfirmed]);

  const merge = async () => {
    if (!target) {
      setTargetMissing(true);
      return;
    }
    const reportFailure = failure.attempt();
    try {
      await mergeTag({id: tag.id, intoTagId: target.id});
      finish(target);
    } catch (error) {
      const reads = tagsReads();
      if (isUnconfirmed(error))
        setUnconfirmed((first) => (first && first.reads === reads ? first : {into: target, reads}));
      reportFailure(error);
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
      <SelectField
        label='Merge into'
        placeholder='Choose a tag'
        value={target?.id ?? null}
        disabled={busy}
        failure={{text: targetMissing ? 'Choose a tag.' : undefined, room: ['Choose a tag.']}}
        options={options.filter(({value}) => value !== tag.id)}
        search={{label: 'Search tags', noMatch: 'No tags match'}}
        onValueChange={(id) => {
          setTarget(tags?.find((other) => other.id === id) ?? null);
          setTargetMissing(false);
        }}
      />
      <PropertyList>
        <PropertyRow label='Tag'>
          <TagWithTransactions tag={tag}>
            {transactionCount(tag.transactionCount)}
          </TagWithTransactions>
        </PropertyRow>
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
      <SettingsFormActions failure={failure.inPlace}>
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
        // Radix: a single ToggleGroup clears its value when the active item is clicked again.
        onValueChange={(next) => next && onChange(next as TagColor)}
        className='w-full flex-nowrap justify-start gap-0 sm:-ml-1.5'
      >
        {TAG_COLORS.map((color) => (
          <ToggleGroupItem
            key={color}
            value={color}
            aria-label={TAG_COLOR_META[color].label}
            className='group/colour h-11 min-w-0 flex-1 rounded-full p-0 hover:bg-transparent focus-visible:outline-none data-[state=on]:bg-transparent sm:h-10 sm:max-w-10'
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
