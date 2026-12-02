import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  type BankTransactionCategory,
  type Tag as TagItem,
} from '@wisp/contracts';
import {CircleCheck, CircleSlash2, Shapes, Tag, X} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {
  Drawer,
  DrawerContent,
  DrawerCornerClose,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import {Popover, PopoverContent, PopoverTrigger} from '@/components/ui/popover';
import {cn} from '@/utils/cn';

import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryCommand} from './bank-transaction-category-command';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {TagPicker} from './tag-picker';

export function BankTransactionBulkBar({
  count,
  tooMany,
  onClear,
  children,
}: {
  count: number;
  /** More rows are picked one by one than an action takes; every row matching the filters has no limit. */
  tooMany: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div
      role='toolbar'
      aria-label='Selected transactions'
      data-testid='bank-transaction-bulk-bar'
      // Sticks above the phone tab bar (56px and its safe area) and clear of the page bottom on desktop.
      // The page's colours swapped, so the bar stands apart from the rows in either theme. On phones it spans the list.
      className='sticky bottom-4 z-10 mx-auto flex w-fit max-w-full min-w-0 items-center gap-1 rounded-lg bg-foreground p-1.5 text-background shadow-lg max-md:bottom-[calc(--spacing(17)+env(safe-area-inset-bottom))] max-md:w-full'
    >
      <Button
        variant='ghost'
        size='icon'
        aria-label='Clear the selection'
        onClick={onClear}
        className={cn(BAR_BUTTON, 'shrink-0')}
      >
        <X aria-hidden='true' />
      </Button>
      <p className='min-w-0 pr-2 text-body-small font-medium' aria-live='polite'>
        <span className='whitespace-nowrap'>
          <span className='numeric'>{count}</span> selected
        </span>
        {/* On its own line, so a narrow bar keeps its actions in view. */}
        {tooMany && (
          <span className='block font-normal text-background/70'>
            Up to {BANK_TRANSACTION_BULK_MAX_IDS} at once
          </span>
        )}
      </p>
      <span aria-hidden='true' className='h-5 w-px shrink-0 bg-background/25' />
      <div className='flex min-w-0 items-center gap-1 max-md:flex-1 max-md:justify-end'>
        {children}
      </div>
    </div>
  );
}

const BAR_BUTTON =
  'text-background hover:bg-background/15 hover:text-background focus-visible:outline-background aria-expanded:bg-background/15 dark:hover:bg-background/15';

/** An action's label, read out but not shown on the narrowest phones, so every action keeps its place in the bar. */
function BarLabel({children}: {children: ReactNode}) {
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
  return (
    <Button
      variant='ghost'
      disabled={isSaving || tooMany}
      onClick={() => onApply(!allLeftOut)}
      className={cn(BAR_BUTTON, 'shrink-0')}
    >
      {isSaving ? (
        <PendingLabel>Saving…</PendingLabel>
      ) : allLeftOut ? (
        <>
          <CircleCheck aria-hidden='true' />
          <BarLabel>Count in totals</BarLabel>
        </>
      ) : (
        <>
          <CircleSlash2 aria-hidden='true' />
          <BarLabel>Leave out</BarLabel>
        </>
      )}
    </Button>
  );
}

export function BulkCategoryAction({
  count,
  tooMany,
  sheet,
  isChecking,
  onPick,
}: {
  count: number;
  tooMany: boolean;
  sheet: boolean;
  isChecking: boolean;
  onPick: (category: BankTransactionCategory) => void;
}) {
  const [open, setOpen] = useState(false);
  const disabled = isChecking || tooMany;
  const trigger = (
    <Button
      variant='ghost'
      disabled={disabled}
      onClick={sheet ? () => setOpen(true) : undefined}
      className={cn(BAR_BUTTON, 'shrink-0')}
    >
      {isChecking ? (
        <PendingLabel>Checking…</PendingLabel>
      ) : (
        <>
          <Shapes aria-hidden='true' />
          <BarLabel>Category</BarLabel>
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
      <>
        {trigger}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent
            data-testid='bulk-category-sheet'
            className='gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'
          >
            <DrawerHeader className='relative flex h-14 shrink-0 flex-row items-center border-b px-4 py-0 pr-14 text-left'>
              <DrawerTitle>
                Category for <span className='numeric'>{count}</span>
              </DrawerTitle>
              <DrawerDescription className='sr-only'>
                Choose one category for the selected transactions
              </DrawerDescription>
              <DrawerCornerClose />
            </DrawerHeader>
            {/* A plain scroller: the drawer tells a scroll from a drag down by it. */}
            <div className='min-h-0 overflow-y-auto overscroll-contain'>
              <div className='grid gap-2 p-2'>
                {groupCategories(PICKABLE_CATEGORIES).map((group) => (
                  <div key={group.label ?? 'categories'}>
                    {group.label && (
                      <p aria-hidden='true' className={cn(CATEGORY_GROUP_LABEL, 'px-2 pt-2 pb-1')}>
                        {group.label}
                      </p>
                    )}
                    <ul aria-label={group.label ?? 'Categories'} className={CHOICE_LIST}>
                      {group.categories.map((category) => (
                        <li key={category}>
                          <button
                            type='button'
                            onClick={() => pick(category)}
                            className={cn(CHOICE_ROW, 'flex items-center gap-3')}
                          >
                            <BankTransactionCategoryIcon
                              category={category}
                              className='size-8 shrink-0'
                              iconClassName='size-4'
                            />
                            <span className='min-w-0 truncate'>
                              {formatBankTransactionCategory(category)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </DrawerContent>
        </Drawer>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side='top' align='start' className='w-64 p-0'>
        <BankTransactionCategoryCommand onPick={pick} />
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
      className={cn(BAR_BUTTON, 'shrink-0')}
    >
      {isSaving ? (
        <PendingLabel>Saving…</PendingLabel>
      ) : (
        <>
          <Tag aria-hidden='true' />
          <BarLabel>Tag</BarLabel>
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
    />
  );

  if (sheet) {
    return (
      <>
        {trigger}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent
            data-testid='bulk-tag-sheet'
            className='gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'
          >
            <DrawerHeader className='relative flex h-14 shrink-0 flex-row items-center border-b px-4 py-0 pr-14 text-left'>
              <DrawerTitle>
                Tag <span className='numeric'>{count}</span>
              </DrawerTitle>
              <DrawerDescription className='sr-only'>
                Choose or create a tag for the selected transactions
              </DrawerDescription>
              <DrawerCornerClose />
            </DrawerHeader>
            <div className='p-2'>{picker}</div>
          </DrawerContent>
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
