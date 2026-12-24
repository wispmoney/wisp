import type {BankTransaction} from '@wisp/contracts';
import {ArrowLeftRight, Circle, CircleCheck, Clock, StickyNote} from 'lucide-react';
import {Fragment, type KeyboardEvent, type MouseEvent} from 'react';

import {Figure} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  isPendingBankTransaction,
  resolveBankTransactionDisplayTitle,
  toBankTransactionCategory,
} from '@/features/banking/utils/formatters';
import {useLongPress} from '@/hooks/use-long-press';
import {cn} from '@/utils/cn';

import {categoryOf, shortDate, signedAmount} from '../utils/lines';

export type RowPicking = {
  active: boolean;
  isLocked: boolean;
  isPicked: (id: string) => boolean;
  toggle: (id: string, options?: {range?: boolean; from?: HTMLElement}) => void;
};

type TransactionRowProps = {
  transaction: BankTransaction;
  account: string | null;
  dated: false | {withYear: boolean};
  open: boolean;
  picking?: RowPicking;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
};

const leftOutLabel = (hiddenAccount: boolean) => (hiddenAccount ? 'Hidden account' : 'Left out');

type MarkSize = 'row' | 'dated' | 'cell' | 'preview';
const MARK_SIZE = {
  row: 'size-mark',
  dated: 'size-dated-mark',
  preview: 'size-preview-mark',
} as const;

export function CategoryMark({
  transaction,
  size,
  testId,
  className,
}: {
  transaction: BankTransaction;
  size: MarkSize;
  testId?: string;
  className?: string;
}) {
  const {icon: Icon, tone} =
    transaction.cashFlowTreatment === 'INTERNAL'
      ? {icon: ArrowLeftRight, tone: undefined}
      : categoryMark(toBankTransactionCategory(transaction.category));
  return (
    <Mark icon={<Icon />} tone={tone} size={size} data-testid={testId} className={className} />
  );
}

export function Leading({
  transaction,
  size,
}: {
  transaction: BankTransaction;
  size: keyof typeof MARK_SIZE;
}) {
  if (transaction.merchantLogoUrl)
    return (
      <MerchantLogoTile transaction={transaction} className={cn(MARK_SIZE[size], 'border-0')} />
    );
  return <CategoryMark transaction={transaction} size={size} testId='ledger-row-mark' />;
}

const QUICK_PICK =
  'hit-area focus-inside pointer-events-auto grid size-full cursor-pointer place-items-center rounded-full [&_svg]:icon-stroke';

export function TransactionRow({
  transaction,
  account,
  dated,
  open,
  picking,
  onOpen,
}: TransactionRowProps) {
  const title = resolveBankTransactionDisplayTitle(transaction);
  const category = categoryOf(transaction);
  const pending = isPendingBankTransaction(transaction);
  const leftOut = transaction.leftOutOfTotals || transaction.bankAccountHidden;
  const hiddenAccount = transaction.bankAccountHidden && !transaction.leftOutOfTotals;
  const amount = Number(transaction.amount);
  const shownAmount = signedAmount(amount, transaction.currency);
  const incoming = amount > 0 && transaction.cashFlowTreatment !== 'INTERNAL';
  const isPicked = picking?.isPicked(transaction.id) ?? false;
  const picked = picking?.active ? isPicked : undefined;
  const date = dated ? shortDate(transaction.date, dated.withYear) : null;
  const longPress = useLongPress((row) => picking?.toggle(transaction.id, {from: row}));
  const notes = [
    transaction.note ? 'with a note' : null,
    transaction.tags.length > 0
      ? `tagged ${transaction.tags.map(({name}) => name).join(', ')}`
      : null,
  ].filter(Boolean);

  const shownCategory = leftOut ? leftOutLabel(hiddenAccount) : category.label;
  const detail = [shownCategory, account, ...transaction.tags.map(({name}) => name)]
    .filter(Boolean)
    .join(' · ');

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
      className={cn(
        'group/item @container/rows relative data-picked-row:has-[+_[data-picked-row]]:[--fill-radius-bottom:0px] pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] [[data-picked-row]+&]:data-picked-row:[--fill-radius-top:0px]',
        dated ? 'min-h-dated-row' : 'min-h-row',
      )}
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
            <Leading transaction={transaction} size={dated ? 'dated' : 'row'} />
          </span>
        }
        title={
          <>
            {pending ? (
              <span className='flex flex-wrap items-center gap-x-1.5'>
                <span className='max-w-max min-w-0 flex-[1_1_3.5rem] truncate'>{title}</span>{' '}
                <span
                  data-testid='ledger-row-pending'
                  className='flex h-lh max-w-full shrink-0 flex-row-reverse flex-wrap items-center justify-end gap-x-1 overflow-hidden text-detail text-ink-quiet group-[[aria-current=true]:active:enabled]/row:text-ink-soft'
                >
                  Pending
                  <Clock aria-hidden className='size-3 icon-stroke' />
                </span>
              </span>
            ) : (
              title
            )}
            {date && <span className='sr-only'>, {date}</span>}
            {notes.length > 0 && <span className='sr-only'>, {notes.join(', ')}</span>}
          </>
        }
        detail={
          <span data-testid='ledger-row-meta'>
            {transaction.note && (
              <StickyNote
                aria-hidden
                data-testid='ledger-row-note'
                className='mr-1 inline size-3 icon-stroke align-[-0.1em]'
              />
            )}
            {detail}
          </span>
        }
        cells={[
          <Fragment key='category'>
            <CategoryMark transaction={transaction} size='cell' />
            <span data-testid='ledger-row-category'>{shownCategory}</span>
          </Fragment>,
          account ? (
            <span key='account' data-testid='ledger-row-account'>
              {account}
            </span>
          ) : null,
        ]}
        value={
          <span className={cn('flex flex-col items-end', leftOut && 'text-ink-quiet')}>
            <Figure
              size='amount'
              longest={{text: shownAmount}}
              data-testid='ledger-row-amount'
              className={cn(leftOut && 'line-through')}
            >
              {shownAmount}
            </Figure>
          </span>
        }
        incoming={incoming && !leftOut}
        data-transaction-row
        className={cn(
          dated && '[--row-mark:var(--spacing-dated-mark)]',
          pending && '[--title-room:8rem]',
        )}
      />
      {picking && (
        <span
          className={cn(
            'pointer-events-none absolute top-1/2 left-0 grid -translate-y-1/2',
            dated &&
              'text-date @min-phone/rows:left-[calc(var(--lead-width)+var(--spacing-row-gap))]',
            MARK_SIZE[dated ? 'dated' : 'row'],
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
