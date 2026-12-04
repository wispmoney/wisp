import {TAG_COLORS, TAG_NAME_MAX_LENGTH, type TagColor, type TagWithCount} from '@wisp/contracts';
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  CloudOff,
  GitMerge,
  Tag,
  Trash2,
} from 'lucide-react';
import {type ReactNode, useId, useRef, useState} from 'react';
import {toast} from 'sonner';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {StepFrame} from '@/components/shared/step-frame';
import {Alert, AlertAction, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogCornerClose,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {Skeleton} from '@/components/ui/skeleton';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {
  tagSaveFailure,
  useDeleteTag,
  useGetTags,
  useMergeTag,
  useTransactionsWithBoth,
  useUpdateTag,
} from '@/features/banking/api/use-notes-and-tags';
import {TagPicker} from '@/features/banking/components/tag-picker';
import {TagDot, TagPill} from '@/features/banking/components/tag-pill';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';
import {TextBone} from '@/features/dashboard/components/loading';
import {HttpError, wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {SettingsGroup, SettingsList, SettingsRowButton} from './settings-group';

const transactionCount = (count: number) =>
  `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`;

export function TagSettings() {
  const {tags, isError, error, refetch} = useGetTags();

  return (
    <SettingsGroup
      id='tags-heading'
      title='Your tags'
      description='Group transactions across categories, such as a trip or a renovation.'
    >
      {isError && !tags ? (
        <LoadErrorState title="Couldn't load your tags" error={error} onRetry={refetch} />
      ) : !tags ? (
        <Skeleton className='h-32 w-full rounded-lg bg-card' />
      ) : tags.length === 0 ? (
        <StateMessage
          icon={Tag}
          title='No tags yet'
          description="Add a tag in a transaction's details, or tag several at once with Select on Transactions."
        />
      ) : (
        <SettingsList>
          {tags.map((tag) => (
            <TagDialog key={tag.id} tag={tag} hasOthers={tags.length > 1} />
          ))}
        </SettingsList>
      )}
    </SettingsGroup>
  );
}

function TagDialog({tag, hasOthers}: {tag: TagWithCount; hasOthers: boolean}) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const [opened, setOpened] = useState({name: tag.name, color: tag.color});
  const [step, setStep] = useState<'edit' | 'merge' | 'merge-confirm' | 'delete'>('edit');
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState<TagColor>(tag.color);
  const [target, setTarget] = useState<TagWithCount | null>(null);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const {updateTag, isPending: isSaving} = useUpdateTag();
  const {mergeTag, isPending: isMerging} = useMergeTag();
  const {deleteTag, isPending: isDeleting} = useDeleteTag();
  const overlap = useTransactionsWithBoth(
    step === 'merge-confirm' && target && tag.transactionCount > 0 ? [tag, target] : null,
  );
  const mergedCount = !target
    ? undefined
    : tag.transactionCount === 0
      ? target.transactionCount
      : overlap.count === undefined
        ? undefined
        : target.transactionCount + tag.transactionCount - overlap.count;
  const inputId = useId();
  const busy = isSaving || isMerging || isDeleting;
  const merging = step === 'merge' || step === 'merge-confirm';

  const changeOpen = (next: boolean) => {
    openRef.current = next;
    if (next) {
      setOpened({name: tag.name, color: tag.color});
      setStep('edit');
      setName(tag.name);
      setColor(tag.color);
      setTarget(null);
      setNameProblem(null);
      setFailure(null);
    }
    setOpen(next);
  };
  const close = () => changeOpen(false);
  // The dialog may have closed while the request ran; then only a toast can say it failed.
  const fail = (message: string) => {
    if (openRef.current) setFailure(message);
    else toast.error(message);
  };
  const goTo = (next: typeof step) => {
    setFailure(null);
    setStep(next);
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameProblem('Enter a name.');
      return;
    }
    const renamed = trimmed !== opened.name;
    const recoloured = color !== opened.color;
    if (!renamed && !recoloured) {
      close();
      return;
    }
    setFailure(null);
    try {
      await updateTag({
        id: tag.id,
        ...(renamed && {name: trimmed}),
        ...(recoloured && {color}),
      });
      close();
    } catch (error) {
      const message = tagSaveFailure(error, "Couldn't save the tag. Try again.");
      if (!message) return;
      if (openRef.current && error instanceof HttpError && error.status === 409)
        setNameProblem(message);
      else fail(message);
    }
  };

  const merge = async (into: TagWithCount) => {
    setFailure(null);
    try {
      await mergeTag({id: tag.id, intoTagId: into.id});
      close();
      toast.success(`Merged ${tag.name} into ${into.name}`);
    } catch (error) {
      if (!wasToasted(error)) fail("Couldn't merge the tags. Try again.");
    }
  };

  const remove = async () => {
    setFailure(null);
    try {
      await deleteTag(tag.id);
      close();
      toast.success(`Deleted ${tag.name}`);
    } catch (error) {
      if (!wasToasted(error)) fail("Couldn't delete the tag. Try again.");
    }
  };

  const failureAlert = failure && <FailureAlert>{failure}</FailureAlert>;

  return (
    <ResponsiveDialog open={open} onOpenChange={changeOpen}>
      <ResponsiveDialogTrigger asChild>
        <SettingsRowButton
          label={
            <span className='flex min-w-0 items-center gap-2.5'>
              <TagDot color={tag.color} className='size-2.5' />
              <span className='wrap-anywhere'>{tag.name}</span>
            </span>
          }
          value={<span className='block pl-5'>{transactionCount(tag.transactionCount)}</span>}
          aria-label={`Edit ${tag.name}`}
        />
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent
        dismiss={merging ? 'own' : 'cancel'}
        ownScroll={merging}
        className={cn(
          'md:max-w-md',
          merging && 'flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0',
        )}
      >
        {merging && <ResponsiveDialogCornerClose label='Close' className='max-md:top-9' />}
        {step === 'edit' && (
          <form
            className='grid gap-5'
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Edit tag</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                On {transactionCount(tag.transactionCount)}.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <ResponsiveDialogBody className='grid gap-5'>
              {failureAlert}
              <div
                aria-hidden='true'
                className='grid place-items-center rounded-lg bg-muted px-4 py-5'
              >
                <TagPill tag={{name: name.trim() || 'Tag name', color}} size='field' />
              </div>
              <div className='grid gap-2'>
                <label htmlFor={inputId} className='text-body-small font-medium'>
                  Name
                </label>
                <Input
                  id={inputId}
                  value={name}
                  maxLength={TAG_NAME_MAX_LENGTH}
                  autoFocus
                  disabled={busy}
                  aria-invalid={nameProblem ? true : undefined}
                  aria-describedby={nameProblem ? `${inputId}-problem` : undefined}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameProblem(null);
                  }}
                />
                {nameProblem && (
                  <p
                    id={`${inputId}-problem`}
                    role='alert'
                    className='text-body-small text-destructive'
                  >
                    {nameProblem}
                  </p>
                )}
              </div>
              <ColorChoice value={color} disabled={busy} onChange={setColor} />
              <div className='divide-y overflow-hidden rounded-lg border'>
                <ActionRow
                  icon={<GitMerge />}
                  label='Merge into another tag'
                  hint='Its transactions move there'
                  disabled={busy || !hasOthers}
                  onClick={() => goTo('merge')}
                />
                <ActionRow
                  icon={<Trash2 />}
                  label='Delete tag'
                  destructive
                  disabled={busy}
                  onClick={() => goTo('delete')}
                />
              </div>
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter className='gap-2'>
              <Button type='submit' disabled={busy} className='max-sm:h-11 md:order-2'>
                {isSaving ? <PendingLabel>Saving…</PendingLabel> : 'Save'}
              </Button>
              <ResponsiveDialogClose asChild>
                <Button variant='outline' type='button' className='max-sm:h-11 md:order-1'>
                  Cancel
                </Button>
              </ResponsiveDialogClose>
            </ResponsiveDialogFooter>
          </form>
        )}
        {step === 'merge' && (
          <StepFrame
            title={`Merge ${tag.name} into…`}
            description='Choose the tag to keep. It keeps its name and colour.'
            onBack={() => goTo('edit')}
            backLabel='Back to the tag'
            body={
              <div className='rounded-md border'>
                <TagPicker
                  excludeId={tag.id}
                  onPick={(picked) => {
                    setTarget(picked);
                    goTo('merge-confirm');
                  }}
                />
              </div>
            }
          />
        )}
        {step === 'merge-confirm' && target && (
          <StepFrame
            title='Merge tags'
            srDescription={`Merge ${tag.name} into ${target.name}.`}
            onBack={busy ? undefined : () => goTo('merge')}
            backLabel='Back to the tags'
            body={
              <div className='grid grid-cols-1 gap-4'>
                {failureAlert}
                {overlap.error && !wasToasted(overlap.error) && (
                  <Alert role='alert' variant='destructive'>
                    <CloudOff aria-hidden='true' />
                    <AlertDescription className='text-foreground'>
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
                    <span className='ml-auto shrink-0 text-body-small text-muted-foreground line-through'>
                      Deleted
                    </span>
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
                          <ArrowRight
                            aria-hidden='true'
                            className='size-3.5 text-muted-foreground'
                          />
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
                <ul className='grid list-disc gap-1 pl-5 text-body-small text-muted-foreground'>
                  {tag.transactionCount > 0 && (
                    <li>
                      {transactionCount(tag.transactionCount)}{' '}
                      {tag.transactionCount === 1 ? 'gets' : 'get'}{' '}
                      <span className='wrap-anywhere text-foreground'>{target.name}</span>
                      {overlap.isLoading ? (
                        <>
                          {' '}
                          <TextBone className='w-[9em]' />
                        </>
                      ) : (
                        !!overlap.count && <> ({overlap.count.toLocaleString()} already have it)</>
                      )}
                      .
                    </li>
                  )}
                  <li>
                    <span className='wrap-anywhere text-foreground'>{tag.name}</span> is deleted.
                    This can&apos;t be undone.
                  </li>
                </ul>
              </div>
            }
            footer={
              <>
                <Button
                  variant='outline'
                  disabled={busy}
                  onClick={() => goTo('merge')}
                  className='order-2 md:order-1'
                >
                  Cancel
                </Button>
                <Button
                  disabled={busy || overlap.isLoading}
                  onClick={() => void merge(target)}
                  className='order-1 min-w-0 md:order-2'
                >
                  {isMerging ? (
                    <PendingLabel>Merging…</PendingLabel>
                  ) : (
                    <span className='truncate'>Merge into {target.name}</span>
                  )}
                </Button>
              </>
            }
          />
        )}
        {step === 'delete' && (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Delete tag</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Delete <span className='wrap-anywhere text-foreground'>{tag.name}</span>? Wisp
                removes it from {transactionCount(tag.transactionCount)}. This can&apos;t be undone.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            {failureAlert && <ResponsiveDialogBody>{failureAlert}</ResponsiveDialogBody>}
            <ResponsiveDialogFooter className='gap-2'>
              <Button
                variant='destructive'
                disabled={busy}
                onClick={() => void remove()}
                className='order-1 max-sm:h-11 md:order-2'
              >
                {isDeleting ? 'Deleting…' : 'Delete tag'}
              </Button>
              <Button
                variant='outline'
                disabled={busy}
                onClick={() => goTo('edit')}
                className='order-2 max-sm:h-11 md:order-1'
              >
                Back
              </Button>
            </ResponsiveDialogFooter>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function ActionRow({
  icon,
  label,
  hint,
  destructive = false,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  destructive?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      disabled={disabled}
      onClick={onClick}
      className='flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60'
    >
      <span
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-md bg-muted [&_svg]:size-4',
          destructive && 'text-destructive',
        )}
        aria-hidden='true'
      >
        {icon}
      </span>
      <span className='min-w-0 flex-1'>
        <span className={cn('block text-body font-medium', destructive && 'text-destructive')}>
          {label}
        </span>
        {hint && <span className='block text-body-small text-muted-foreground'>{hint}</span>}
      </span>
      {!destructive && (
        <ChevronRight aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
      )}
    </button>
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
                'grid aspect-square w-[calc(100%-(--spacing(2)))] max-w-8 place-items-center rounded-full bg-(--tag) text-on-tag ring-offset-2 ring-offset-background in-data-[state=on]:ring-2 in-data-[state=on]:ring-foreground max-[359px]:max-w-7 sm:max-w-7',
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
