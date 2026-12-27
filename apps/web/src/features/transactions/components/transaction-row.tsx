import type {BankTransaction} from '@wisp/contracts';
import {Circle, CircleCheck} from 'lucide-react';
import {Fragment, type KeyboardEvent, type MouseEvent} from 'react';

import {WordsBone} from '@/components/core/line-bone';
import {Row} from '@/components/core/row';
import {CategoryMark, PaymentMark} from '@/features/banking/components/merchant-mark';
import {drawTransaction, shownCategoryOf} from '@/features/banking/components/transaction-drawing';
import {resolveBankTransactionDisplayTitle} from '@/features/banking/utils/formatters';
import {type SecondAmount} from '@/features/banking/utils/transaction-lines';
import {useLongPress} from '@/hooks/use-long-press';
import {cn} from '@/utils/cn';

import {shortDate} from '../utils/lines';

export type RowPicking = {
  active: boolean;
  isLocked: boolean;
  isPicked: (id: string) => boolean;
  toggle: (id: string, options?: {range?: boolean; from?: HTMLElement}) => void;
};

type TransactionRowProps = {
  transaction: BankTransaction;
  account: string | null;
  isAccountAwaited: boolean;
  second?: SecondAmount;
  dated: false | {withYear: boolean};
  open: boolean;
  picking?: RowPicking;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
};

const QUICK_PICK =
  'hit-area focus-inside pointer-events-auto grid size-full place-items-center rounded-full [&_svg]:icon-stroke';

export function TransactionRow({
  transaction,
  account,
  isAccountAwaited,
  second,
  dated,
  open,
  picking,
  onOpen,
}: TransactionRowProps) {
  const title = resolveBankTransactionDisplayTitle(transaction);
  const isPicked = picking?.isPicked(transaction.id) ?? false;
  const picked = picking?.active ? isPicked : undefined;
  const date = dated ? shortDate(transaction.date, dated.withYear) : null;
  const longPress = useLongPress((row) => picking?.toggle(transaction.id, {from: row}));
  const shownCategory = shownCategoryOf(transaction);

  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (longPress.endsLongPress()) return;
    if (picking?.active) picking.toggle(transaction.id, {range: event.shiftKey});
    else onOpen(transaction.id, event.currentTarget);
  };
  const pickWithKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!picking || !event.shiftKey || event.key !== ' ') return;
    event.preventDefault();
    if (event.type === 'keydown' && !event.repeat)
      picking.toggle(transaction.id, {range: picking.active, from: event.currentTarget});
  };

  return (
    <li
      data-testid={`bank-transaction-row-${transaction.id}`}
      data-picked-row={picked || undefined}
      className='group/item @container/rows relative min-h-row data-picked-row:has-[+_[data-picked-row]]:[--fill-radius-bottom:0px] pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] [[data-picked-row]+&]:data-picked-row:[--fill-radius-top:0px]'
      {...longPress.handlers}
    >
      <Row
        selected={open}
        aria-pressed={picked}
        data-picked={picked || undefined}
        aria-disabled={(picking?.active && picking.isLocked) || undefined}
        aria-keyshortcuts={picking ? 'Shift+Space' : undefined}
        onClick={click}
        onKeyDown={pickWithKeys}
        onKeyUp={pickWithKeys}
        lead={date === null ? undefined : <span aria-hidden>{date}</span>}
        leading={
          <span
            className={cn(
              'contents',
              picking?.active
                ? '*:invisible'
                : 'group-has-[[role=checkbox]:focus-visible]/item:*:invisible pointer-fine:group-hover/item:*:invisible',
            )}
          >
            <PaymentMark transaction={transaction} />
          </span>
        }
        cells={[
          <Fragment key='category'>
            <CategoryMark transaction={transaction} size='cell' />
            <span data-testid='ledger-row-category'>{shownCategory}</span>
          </Fragment>,
          account ? (
            <span key='account' data-testid='ledger-row-account'>
              {isAccountAwaited ? <WordsBone>{account}</WordsBone> : account}
            </span>
          ) : null,
        ]}
        {...drawTransaction({transaction, account, isAccountAwaited, second, dateBefore: date})}
        data-transaction-row
      />
      {picking && (
        <span
          className={cn(
            'pointer-events-none absolute top-1/2 left-0 grid size-mark -translate-y-1/2',
            dated &&
              'text-date @min-phone/rows:left-[calc(var(--lead-width)+var(--spacing-row-gap))]',
          )}
        >
          <button
            type='button'
            role='checkbox'
            aria-checked={isPicked}
            aria-label={`Select ${title}`}
            aria-disabled={picking.isLocked || undefined}
            tabIndex={picking.active ? -1 : undefined}
            onClick={(event) => {
              if (longPress.endsLongPress()) return;
              const row = event.currentTarget.closest('li')!.querySelector('button')!;
              picking.toggle(transaction.id, {range: event.shiftKey, from: row});
            }}
            className={cn(
              QUICK_PICK,
              isPicked ? 'text-paper [&_svg]:fill-action' : 'text-ink-quiet',
              picking.active && (isPicked ? '[&_svg]:p-picked-inset' : '[&_svg]:p-unpicked-inset'),
              picking.active ? '[&_svg]:size-full' : '[&_svg]:size-glyph',
              !picking.active &&
                'opacity-0 focus-visible:opacity-100 pointer-coarse:hidden pointer-fine:group-hover/item:opacity-100',
            )}
          >
            {isPicked ? <CircleCheck aria-hidden /> : <Circle aria-hidden />}
          </button>
        </span>
      )}
    </li>
  );
}
