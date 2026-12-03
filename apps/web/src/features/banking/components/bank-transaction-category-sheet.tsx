import type {BankTransactionCategory} from '@wisp/contracts';
import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {cn} from '@/utils/cn';

import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '../utils/bank-transaction-category-meta';
import {formatBankTransactionCategory} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {PickerSheetContent} from './picker-sheet-content';

/** The category list as a sheet from the bottom, for screens where the transaction details are a sheet too. */
export function BankTransactionCategorySheet({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  selected,
  onPick,
  'data-testid': testId,
}: {
  /** Opens the sheet, and takes focus back when it closes. */
  trigger: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: string;
  selected?: BankTransactionCategory | '';
  onPick: (category: BankTransactionCategory) => void;
  'data-testid'?: string;
}) {
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => onOpenChange(false));
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <PickerSheetContent
        ref={escapeRef}
        onEscapeKeyDown={escapeToTopmost}
        // The drawer focuses nothing by itself; a keyboard starts on the saved category, or the first.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const content = event.target as HTMLElement;
          const choice =
            content.querySelector<HTMLElement>('[aria-current="true"]') ??
            content.querySelector<HTMLElement>('li button');
          choice?.focus({preventScroll: false});
        }}
        data-testid={testId}
        title={title}
        description={description}
      >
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
                        aria-current={selected === category ? 'true' : undefined}
                        onClick={() => onPick(category)}
                        className={cn(CHOICE_ROW, 'flex items-center gap-3')}
                      >
                        <BankTransactionCategoryIcon
                          category={category}
                          className='size-8 shrink-0'
                          iconClassName='size-4'
                        />
                        <span className='min-w-0 wrap-anywhere'>
                          {formatBankTransactionCategory(category)}
                        </span>
                        {selected === category && (
                          <Check aria-hidden='true' className='ml-auto size-4 shrink-0' />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </PickerSheetContent>
    </Drawer>
  );
}
