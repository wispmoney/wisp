import {BANK_TRANSACTION_BULK_MAX_IDS, type BankTransactionCategory} from '@wisp/contracts';
import {Eye, EyeOff, Tag, X} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {Button} from '@/components/ui/button';
import {
  Drawer,
  DrawerContent,
  DrawerCornerClose,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {cn} from '@/utils/cn';

import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';

/**
 * The bar under the list while rows are picked: "3 selected", a way to clear the selection, and the actions that
 * apply to every picked row. It sticks to the bottom of the view, above the phone tab bar.
 */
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
  /** The bulk actions, each a button in the bar. */
  children: ReactNode;
}) {
  return (
    <div
      role='toolbar'
      aria-label='Selected transactions'
      data-testid='bank-transaction-bulk-bar'
      // Sticks above the phone tab bar (56px and its safe area) and clear of the page bottom on desktop.
      className='sticky bottom-4 z-10 mx-auto flex w-fit max-w-full min-w-0 items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg max-md:bottom-[calc(--spacing(17)+env(safe-area-inset-bottom))]'
    >
      <Button
        variant='ghost'
        size='icon'
        aria-label='Clear the selection'
        onClick={onClear}
        className='shrink-0'
      >
        <X aria-hidden='true' />
      </Button>
      <p className='min-w-0 px-1 text-body-small font-medium' aria-live='polite'>
        <span className='whitespace-nowrap'>
          <span className='numeric'>{count}</span> selected
        </span>
        {/* On its own line, so a narrow bar keeps its actions in view. */}
        {tooMany && (
          <span className='block font-normal text-muted-foreground'>
            Up to {BANK_TRANSACTION_BULK_MAX_IDS} at once
          </span>
        )}
      </p>
      <span aria-hidden='true' className='mx-1 h-5 w-px shrink-0 bg-border' />
      <div className='flex min-w-0 items-center gap-1'>{children}</div>
    </div>
  );
}

/** An action's label, read out but not shown on the narrowest phones, so every action keeps its place in the bar. */
function BarLabel({children}: {children: ReactNode}) {
  return <span className='max-[360px]:sr-only'>{children}</span>;
}

/**
 * The bar's Leave out action, or Count in totals when every picked row is left out already. It applies at once; the
 * rows show the result.
 */
export function BulkLeftOutAction({
  tooMany,
  allLeftOut,
  isSaving,
  onApply,
}: {
  tooMany: boolean;
  /** Every picked row is left out, so the action counts them again. */
  allLeftOut: boolean;
  isSaving: boolean;
  onApply: (leftOutOfTotals: boolean) => void;
}) {
  return (
    <Button
      variant='ghost'
      disabled={isSaving || tooMany}
      onClick={() => onApply(!allLeftOut)}
      className='shrink-0'
    >
      {isSaving ? (
        <PendingLabel>Saving…</PendingLabel>
      ) : allLeftOut ? (
        <>
          <Eye aria-hidden='true' />
          <BarLabel>Count in totals</BarLabel>
        </>
      ) : (
        <>
          <EyeOff aria-hidden='true' />
          <BarLabel>Leave out</BarLabel>
        </>
      )}
    </Button>
  );
}

/**
 * The bar's Category action: a menu of categories on desktop, a bottom sheet of them on phones. Picking one hands it
 * on; the step that follows asks which rows change.
 */
export function BulkCategoryAction({
  count,
  tooMany,
  sheet,
  isChecking,
  onPick,
}: {
  count: number;
  tooMany: boolean;
  /** Phones pick from a bottom sheet. */
  sheet: boolean;
  /** The pick's preview is loading. */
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
      className='shrink-0'
    >
      {isChecking ? (
        <PendingLabel>Checking…</PendingLabel>
      ) : (
        <>
          <Tag aria-hidden='true' />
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
                Pick one category for the selected transactions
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
                    <ul aria-label={group.label ?? 'Categories'} className='grid'>
                      {group.categories.map((category) => (
                        <li key={category}>
                          <button
                            type='button'
                            onClick={() => pick(category)}
                            className='flex min-h-14 w-full items-center gap-3 rounded-sm px-2 text-left text-body hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
                          >
                            <BankTransactionCategoryIcon
                              category={category}
                              className='size-9 shrink-0'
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
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side='top' align='start' className='w-60'>
        {groupCategories(PICKABLE_CATEGORIES).map((group) => (
          <DropdownMenuGroup key={group.label ?? 'categories'}>
            {group.label && (
              <DropdownMenuLabel className={cn(CATEGORY_GROUP_LABEL, 'pt-2')}>
                {group.label}
              </DropdownMenuLabel>
            )}
            {group.categories.map((category) => (
              <DropdownMenuItem key={category} onSelect={() => pick(category)}>
                <BankTransactionCategoryIcon
                  category={category}
                  className='size-5 shrink-0'
                  iconClassName='size-3'
                />
                <span className='min-w-0 truncate'>{formatBankTransactionCategory(category)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
