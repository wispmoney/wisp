import type {BankTransactionCategory} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {PickerSheetContent} from '@/components/shared/picker-sheet-content';
import {Drawer, DrawerTrigger} from '@/components/ui/drawer';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';

import {BankTransactionCategoryChoices} from './bank-transaction-category-choices';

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
        // The drawer focuses nothing by itself.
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
        {/* The drawer tells a scroll from a drag down by a plain scroller. */}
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
