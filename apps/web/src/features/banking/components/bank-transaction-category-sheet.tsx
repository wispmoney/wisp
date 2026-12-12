import type {BankTransactionCategory} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';

import {BankTransactionCategoryChoices} from './bank-transaction-category-choices';

/**
 * The category list as a sheet from the bottom, for screens where the transaction details are a sheet too. Its search
 * box narrows the list by any part of a category's name, and takes focus only when tapped.
 */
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
        {/* A plain scroller: the drawer tells a scroll from a drag down by it. Its height holds while the list narrows. */}
        <BankTransactionCategoryChoices
          selected={selected}
          onPick={onPick}
          scroller='native'
          className='h-[78dvh] min-h-0'
        />
      </PickerSheetContent>
    </Drawer>
  );
}
