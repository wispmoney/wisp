import {useNavigate} from '@tanstack/react-router';
import {ArrowDownUp, Check} from 'lucide-react';
import * as React from 'react';

import {Button} from '@/components/ui/button';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {
  Drawer,
  DrawerContent,
  DrawerCornerClose,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';

import type {BankTransactionSortParams} from '../types/bank-transaction';

const SORTS = {
  newest: {label: 'Newest first', sort: {by: 'date', order: 'DESC'}},
  oldest: {label: 'Oldest first', sort: {by: 'date', order: 'ASC'}},
  out: {label: 'Largest out first', sort: {by: 'amount', order: 'ASC'}},
  in: {label: 'Largest in first', sort: {by: 'amount', order: 'DESC'}},
} as const satisfies Record<string, {label: string; sort: NonNullable<BankTransactionSortParams>}>;
type SortId = keyof typeof SORTS;
const SORT_IDS = Object.keys(SORTS) as SortId[];

const sortIdOf = (sort: NonNullable<BankTransactionSortParams>): SortId =>
  SORT_IDS.find((id) => SORTS[id].sort.by === sort.by && SORTS[id].sort.order === sort.order) ??
  'newest';

export function BankTransactionSortMenu({
  sort,
  compact = false,
}: {
  sort: NonNullable<BankTransactionSortParams>;
  /** Only the arrows show, with the order as their name, while the nearest container is under 48rem. */
  compact?: 'narrow' | false;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const current = sortIdOf(sort);
  const select = (id: SortId) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        sort: id === 'newest' ? undefined : SORTS[id].sort,
      }),
    });

  const trigger = (
    <Button
      variant='outline'
      size='sm'
      className={cn(
        'h-12 shrink-0 px-3 max-md:w-12 sm:h-8',
        current === 'newest' && 'border-dashed',
        compact === 'narrow' && '@max-3xl:w-8 @max-3xl:px-0',
      )}
      aria-label={`Order: ${SORTS[current].label}`}
    >
      <ArrowDownUp aria-hidden='true' />
      <span className={cn('max-md:sr-only', compact === 'narrow' && '@max-3xl:sr-only')}>
        {SORTS[current].label}
      </span>
    </Button>
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent data-testid='bank-transaction-order' className='p-0'>
          <DrawerHeader className='relative flex h-14 shrink-0 flex-row items-center border-b px-4 py-0 pr-14 text-left'>
            <DrawerTitle>Order</DrawerTitle>
            <DrawerCornerClose />
          </DrawerHeader>
          <div
            role='radiogroup'
            aria-label='Order'
            className={cn(CHOICE_LIST, 'p-2 pb-[calc(--spacing(2)+env(safe-area-inset-bottom))]')}
          >
            {SORT_IDS.map((id) => (
              <button
                key={id}
                type='button'
                role='radio'
                aria-checked={id === current}
                onClick={() => {
                  select(id);
                  setOpen(false);
                }}
                className={cn(CHOICE_ROW, 'flex items-center justify-between')}
              >
                {SORTS[id].label}
                {id === current && <Check aria-hidden='true' className='size-4 text-primary' />}
              </button>
            ))}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-48'>
        <DropdownMenuLabel className='text-body-small font-normal text-muted-foreground'>
          Order
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current} onValueChange={(id) => select(id as SortId)}>
          {SORT_IDS.map((id) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {SORTS[id].label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
