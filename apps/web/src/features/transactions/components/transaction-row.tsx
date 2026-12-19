import type {BankTransaction} from '@wisp/contracts';
import {ArrowLeftRight, Circle, CircleCheck, CircleHelp, StickyNote} from 'lucide-react';
import {Fragment, type MouseEvent} from 'react';

import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {MerchantLogoTile} from '@/features/banking/components/merchant-logo-tile';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  formatBankTransactionActivity,
  formatBankTransactionCategory,
  isPendingBankTransaction,
  isUncategorized,
  resolveBankTransactionDisplayTitle,
  toBankTransactionCategory,
} from '@/features/banking/utils/formatters';
import {useLongPress} from '@/hooks/use-long-press';
import {cn} from '@/utils/cn';

import {shortDate, signedAmount} from '../utils/lines';

export type RowPicking = {
  active: boolean;
  isPicked: (id: string) => boolean;
  toggle: (id: string, options?: {range?: boolean}) => void;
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

function categoryOf(transaction: BankTransaction) {
  const activity = formatBankTransactionActivity(transaction);
  if (activity) return {label: activity, kind: 'activity' as const};
  if (isUncategorized(transaction)) return {label: 'Uncategorized', kind: 'uncategorized' as const};
  if (transaction.categoryWaitingUntil !== null)
    return {
      label: transaction.category
        ? `${formatBankTransactionCategory(transaction.category)} · Waiting`
        : 'Waiting',
      kind: 'waiting' as const,
    };
  if (!transaction.category && ['PENDING', 'PROCESSING'].includes(transaction.categoryStatus))
    return {label: 'Categorizing…', kind: 'waiting' as const};
  return {
    label: formatBankTransactionCategory(transaction.category),
    kind: 'category' as const,
  };
}

type MarkSize = 'row' | 'dated' | 'cell';
const MARK_SIZE = {row: 'size-mark', dated: 'size-dated-mark'} as const;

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
  const internal = transaction.cashFlowTreatment === 'INTERNAL';
  const category = internal ? null : toBankTransactionCategory(transaction.category);
  const meta = category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const Icon = internal ? ArrowLeftRight : (meta?.icon ?? CircleHelp);
  return (
    <Mark
      icon={<Icon />}
      tone={meta ? (meta.color as `var(--color-${string})`) : undefined}
      size={size}
      data-testid={testId}
      className={className}
    />
  );
}

export function Leading({transaction, size}: {transaction: BankTransaction; size: 'row' | 'dated'}) {
  if (transaction.merchantLogoUrl)
    return (
      <MerchantLogoTile transaction={transaction} className={cn(MARK_SIZE[size], 'border-0')} />
    );
  return <CategoryMark transaction={transaction} size={size} testId='ledger-row-mark' />;
}

const QUICK_PICK =
  'hit-area pointer-events-auto grid size-full cursor-pointer place-items-center rounded-full [&_svg]:size-glyph [&_svg]:icon-stroke';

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
  const incoming = amount > 0 && transaction.cashFlowTreatment !== 'INTERNAL';
  const isPicked = picking?.isPicked(transaction.id) ?? false;
  const picked = picking?.active ? isPicked : undefined;
  const date = dated ? shortDate(transaction.date, dated.withYear) : null;
  const longPress = useLongPress(() => picking?.toggle(transaction.id));
  const notes = [
    transaction.note ? 'with a note' : null,
    transaction.tags.length > 0
      ? `tagged ${transaction.tags.map(({name}) => name).join(', ')}`
      : null,
  ].filter(Boolean);

  const shownCategory = leftOut ? leftOutLabel(hiddenAccount) : category.label;
  const detail = [
    pending ? 'Pending' : null,
    shownCategory,
    account,
    ...transaction.tags.map(({name}) => name),
  ]
    .filter(Boolean)
    .join(' · ');

  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (longPress.endsLongPress()) return;
    if (picking?.active) picking.toggle(transaction.id, {range: event.shiftKey});
    else onOpen(transaction.id, event.currentTarget);
  };

  return (
    <li
      data-testid={`bank-transaction-row-${transaction.id}`}
      className='group/item relative pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]'
      {...longPress.handlers}
    >
      <Row
        selected={open}
        aria-pressed={picked}
        data-picked={picked || undefined}
        onClick={click}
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
            {title}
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
            <span data-testid='ledger-row-category'>
              {pending ? `Pending · ${shownCategory}` : shownCategory}
            </span>
          </Fragment>,
          account ? (
            <span key='account' data-testid='ledger-row-account'>
              {account}
            </span>
          ) : null,
        ]}
        value={
          <span className={cn('flex flex-col items-end', leftOut && 'text-ink-quiet')}>
            <span data-testid='ledger-row-amount' className={cn(leftOut && 'line-through')}>
              {signedAmount(amount, transaction.currency)}
            </span>
          </span>
        }
        incoming={incoming && !leftOut}
        data-transaction-row
      />
      {picking && (
        <span
          style={dated ? {left: 'calc(var(--lead-width) + var(--spacing-row-gap))'} : undefined}
          className={cn(
            'pointer-events-none absolute top-1/2 left-0 grid -translate-y-1/2',
            MARK_SIZE[dated ? 'dated' : 'row'],
          )}
        >
          <button
            type='button'
            role='checkbox'
            aria-checked={isPicked}
            aria-label={`Select ${title}`}
            onClick={(event) => {
              if (longPress.endsLongPress()) return;
              picking.toggle(transaction.id, {range: event.shiftKey});
            }}
            className={cn(
              QUICK_PICK,
              isPicked ? 'text-action' : 'text-ink-quiet',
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
