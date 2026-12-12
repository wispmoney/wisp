import type {BankTransactionCategory, Tag as TagItem} from '@wisp/contracts';
import {CircleCheck, CircleSlash2, Shapes, Tag} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {Button} from '@/components/ui/button';
import {Drawer} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {cn} from '@/utils/cn';

import {BankTransactionCategoryCommand} from './bank-transaction-category-command';
import {BankTransactionCategorySheet} from './bank-transaction-category-sheet';
import {TagPicker} from './tag-picker';

/** An action's label, read out but not shown on the narrowest phones, so every action keeps its place in the dock. */
function ActionLabel({children}: {children: ReactNode}) {
  return <span className='max-[360px]:sr-only'>{children}</span>;
}

export function BulkLeftOutAction({
  tooMany,
  allLeftOut,
  isSaving,
  onApply,
}: {
  tooMany: boolean;
  allLeftOut: boolean;
  isSaving: boolean;
  onApply: (leftOutOfTotals: boolean) => void;
}) {
  const buttonLabel = () => {
    if (isSaving) return <PendingLabel>Saving…</PendingLabel>;
    if (allLeftOut)
      return (
        <>
          <CircleCheck aria-hidden='true' />
          <ActionLabel>Count in totals</ActionLabel>
        </>
      );
    return (
      <>
        <CircleSlash2 aria-hidden='true' />
        <ActionLabel>Leave out</ActionLabel>
      </>
    );
  };
  return (
    <Button
      variant='ghost'
      disabled={isSaving || tooMany}
      onClick={() => onApply(!allLeftOut)}
      className='shrink-0'
    >
      {buttonLabel()}
    </Button>
  );
}

export function BulkCategoryAction({
  count,
  tooMany,
  sheet,
  isChecking,
  onPick,
  step,
  onStepClose,
}: {
  count: number;
  tooMany: boolean;
  sheet: boolean;
  isChecking: boolean;
  onPick: (category: BankTransactionCategory) => void;
  /** The step that confirms the picked category, shown in this pop-up in place of the list; a sheet shows its own. */
  step?: ReactNode;
  onStepClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const disabled = isChecking || tooMany;
  const trigger = (
    <Button variant='ghost' disabled={disabled} className='shrink-0'>
      {isChecking ? (
        <PendingLabel>Checking…</PendingLabel>
      ) : (
        <>
          <Shapes aria-hidden='true' />
          <ActionLabel>Category</ActionLabel>
        </>
      )}
    </Button>
  );
  const pick = (category: BankTransactionCategory) => {
    setOpen(false);
    onPick(category);
  };

  if (sheet) {
    return (
      <BankTransactionCategorySheet
        trigger={trigger}
        open={open}
        onOpenChange={setOpen}
        data-testid='bulk-category-sheet'
        title={
          <>
            Category for <span className='numeric'>{count}</span>
          </>
        }
        description='Choose one category for the selected transactions'
        onPick={pick}
      />
    );
  }

  return (
    <Popover
      open={open || Boolean(step)}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && step) onStepClose?.();
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side='top'
        align='start'
        aria-label={step ? 'Change category' : undefined}
        // The step puts focus on its own question.
        onOpenAutoFocus={step ? (event) => event.preventDefault() : undefined}
        className={cn(
          'p-0',
          step
            ? 'flex max-h-[min(--spacing(120),var(--radix-popover-content-available-height))] w-88 flex-col overflow-hidden'
            : 'w-64',
        )}
      >
        {step ?? <BankTransactionCategoryCommand onPick={pick} />}
      </PopoverContent>
    </Popover>
  );
}

/** Adds one tag to every picked row: an existing one, or one created from the typed name. */
export function BulkTagAction({
  count,
  tooMany,
  sheet,
  isSaving,
  onPick,
  onCreate,
}: {
  count: number;
  tooMany: boolean;
  sheet: boolean;
  isSaving: boolean;
  onPick: (tag: TagItem) => void;
  onCreate: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = (
    <Button
      variant='ghost'
      disabled={isSaving || tooMany}
      onClick={sheet ? () => setOpen(true) : undefined}
      className='shrink-0'
    >
      {isSaving ? (
        <PendingLabel>Saving…</PendingLabel>
      ) : (
        <>
          <Tag aria-hidden='true' />
          <ActionLabel>Tag</ActionLabel>
        </>
      )}
    </Button>
  );
  const picker = (
    <TagPicker
      onPick={(tag) => {
        setOpen(false);
        onPick(tag);
      }}
      onCreate={(name) => {
        setOpen(false);
        onCreate(name);
      }}
      sheet={sheet}
    />
  );

  if (sheet) {
    return (
      <>
        {trigger}
        <Drawer open={open} onOpenChange={setOpen}>
          <PickerSheetContent
            data-testid='bulk-tag-sheet'
            title={
              <>
                Tag <span className='numeric'>{count}</span>
              </>
            }
            description='Choose or create a tag for the selected transactions'
          >
            <div className='flex h-[78dvh] min-h-0 flex-col'>{picker}</div>
          </PickerSheetContent>
        </Drawer>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side='top' align='start' className='w-64 p-0'>
        {picker}
      </PopoverContent>
    </Popover>
  );
}
