import {TAG_NAME_MAX_LENGTH, type TagWithCount} from '@wisp/contracts';
import {CircleAlert, Tag} from 'lucide-react';
import {useId, useState} from 'react';
import {toast} from 'sonner';

import {PendingLabel} from '@/components/shared/pending-label';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from '@/components/ui/responsive-dialog';
import {Skeleton} from '@/components/ui/skeleton';
import {useDeleteTag, useGetTags, useRenameTag} from '@/features/banking/api/use-notes-and-tags';
import {HttpError, wasToasted} from '@/utils/api';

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
            <TagDialog key={tag.id} tag={tag} />
          ))}
        </SettingsList>
      )}
    </SettingsGroup>
  );
}

/** Renames the tag, or deletes it after a second step that says what goes with it. */
function TagDialog({tag}: {tag: TagWithCount}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'edit' | 'delete'>('edit');
  const [name, setName] = useState(tag.name);
  const [problem, setProblem] = useState<string | null>(null);
  const {renameTag, isPending: isRenaming} = useRenameTag();
  const {deleteTag, isPending: isDeleting} = useDeleteTag();
  const inputId = useId();
  const busy = isRenaming || isDeleting;

  const changeOpen = (next: boolean) => {
    // Each opening starts from the saved name.
    if (next) {
      setStep('edit');
      setName(tag.name);
      setProblem(null);
    }
    setOpen(next);
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setProblem('Enter a name.');
      return;
    }
    if (trimmed === tag.name) {
      setOpen(false);
      return;
    }
    try {
      await renameTag({id: tag.id, name: trimmed});
      setOpen(false);
    } catch (error) {
      if (error instanceof HttpError && error.status === 409)
        setProblem('You already have a tag with this name.');
      else if (!wasToasted(error)) setProblem("Couldn't rename the tag. Try again.");
    }
  };

  const remove = async () => {
    try {
      await deleteTag(tag.id);
      setOpen(false);
      toast.success(`Deleted ${tag.name}`);
    } catch (error) {
      if (!wasToasted(error)) setProblem("Couldn't delete the tag. Try again.");
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={changeOpen}>
      <ResponsiveDialogTrigger asChild>
        <SettingsRowButton
          label={<span className='wrap-anywhere'>{tag.name}</span>}
          value={transactionCount(tag.transactionCount)}
          aria-label={`Edit ${tag.name}`}
        />
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent dismiss='cancel' className='md:max-w-md'>
        {step === 'edit' ? (
          <form
            className='grid gap-4'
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
            <ResponsiveDialogBody className='grid gap-2'>
              <label htmlFor={inputId} className='text-body-small font-medium'>
                Name
              </label>
              <Input
                id={inputId}
                value={name}
                maxLength={TAG_NAME_MAX_LENGTH}
                autoFocus
                disabled={busy}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `${inputId}-problem` : undefined}
                onChange={(event) => {
                  setName(event.target.value);
                  setProblem(null);
                }}
              />
              {problem && (
                <p
                  id={`${inputId}-problem`}
                  role='alert'
                  className='text-body-small text-destructive'
                >
                  {problem}
                </p>
              )}
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter className='gap-2'>
              <Button type='submit' disabled={busy} className='max-sm:h-11 md:order-3'>
                {isRenaming ? <PendingLabel>Saving…</PendingLabel> : 'Save'}
              </Button>
              <ResponsiveDialogClose asChild>
                <Button variant='outline' type='button' className='max-sm:h-11 md:order-2'>
                  Cancel
                </Button>
              </ResponsiveDialogClose>
              <Button
                variant='ghost'
                type='button'
                disabled={busy}
                onClick={() => {
                  setProblem(null);
                  setStep('delete');
                }}
                className='text-destructive hover:text-destructive max-sm:h-11 md:order-1 md:mr-auto'
              >
                Delete tag
              </Button>
            </ResponsiveDialogFooter>
          </form>
        ) : (
          <>
            <ResponsiveDialogHeader className='text-start'>
              <ResponsiveDialogTitle>Delete tag</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Delete <span className='wrap-anywhere text-foreground'>{tag.name}</span>? It comes
                off {transactionCount(tag.transactionCount)}. The transactions stay. This can&apos;t
                be undone.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            {problem && (
              <ResponsiveDialogBody>
                <Alert role='alert' variant='destructive'>
                  <CircleAlert aria-hidden='true' />
                  <AlertDescription className='text-foreground'>{problem}</AlertDescription>
                </Alert>
              </ResponsiveDialogBody>
            )}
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
                onClick={() => setStep('edit')}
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
