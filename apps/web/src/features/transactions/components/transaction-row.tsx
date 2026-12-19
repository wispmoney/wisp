import type {BankTransaction} from '@wisp/contracts';
import {ArrowLeftRight, Circle, CircleCheck, CircleHelp} from 'lucide-react';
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
    return {label: 'Waiting', kind: 'waiting' as const};
  if (!transaction.category && ['PENDING', 'PROCESSING'].includes(transaction.categoryStatus))
    return {label: 'Categorizing…', kind: 'waiting' as const};
  return {
    label: formatBankTransactionCategory(transaction.category),
    kind: 'category' as const,
  };
}

type MarkSize = 'row' | 'dated' | 'cell';
const MARK_SIZE = {row: 'size-mark', dated: 'size-dated-mark'} as const;

function CategoryMark({transaction, size}: {transaction: BankTransaction; size: MarkSize}) {
  const internal = transaction.cashFlowTreatment === 'INTERNAL';
  const category = internal ? null : toBankTransactionCategory(transaction.category);
  const meta = category ? BANK_TRANSACTION_CATEGORY_META[category] : null;
  const Icon = internal ? ArrowLeftRight : (meta?.icon ?? CircleHelp);
  return (
    <Mark
      icon={<Icon />}
      tone={meta ? (meta.color as `var(--color-${string})`) : undefined}
      size={size}
    />
  );
}

function Leading({
  transaction,
  picked,
  size,
}: {
  transaction: BankTransaction;
  picked?: boolean;
  size: 'row' | 'dated';
}) {
  if (picked !== undefined)
    return (
      <span
        aria-hidden
        className={cn(
          MARK_SIZE[size],
          'grid shrink-0 place-items-center [&_svg]:size-glyph [&_svg]:icon-stroke',
          picked ? 'text-action' : 'text-ink-quiet',
        )}
      >
        {picked ? <CircleCheck /> : <Circle />}
      </span>
    );
  if (transaction.merchantLogoUrl)
    return (
      <MerchantLogoTile transaction={transaction} className={cn(MARK_SIZE[size], 'border-0')} />
    );
  return <CategoryMark transaction={transaction} size={size} />;
}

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
  const picked = picking?.active ? picking.isPicked(transaction.id) : undefined;
  const longPress = useLongPress(() => picking?.toggle(transaction.id));
  const notes = [
    transaction.note ? 'with a note' : null,
    transaction.tags.length > 0
      ? `tagged ${transaction.tags.map(({name}) => name).join(', ')}`
      : null,
  ].filter(Boolean);

  const shownCategory = leftOut ? leftOutLabel(hiddenAccount) : category.label;
  const detail = [pending ? 'Pending' : null, shownCategory, account].filter(Boolean).join(' · ');

  const click = (event: MouseEvent<HTMLButtonElement>) => {
    if (longPress.endsLongPress()) return;
    if (picking?.active) picking.toggle(transaction.id, {range: event.shiftKey});
    else onOpen(transaction.id, event.currentTarget);
  };

  return (
    <li
      data-testid={`bank-transaction-row-${transaction.id}`}
      className='pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]'
      {...longPress.handlers}
    >
      <Row
        selected={open}
        aria-pressed={picked}
        onClick={click}
        lead={dated ? shortDate(transaction.date, dated.withYear) : undefined}
        leading={
          <Leading transaction={transaction} picked={picked} size={dated ? 'dated' : 'row'} />
        }
        title={
          <>
            {title}
            {notes.length > 0 && <span className='sr-only'>, {notes.join(', ')}</span>}
          </>
        }
        detail={detail}
        cells={[
          <Fragment key='category'>
            <CategoryMark transaction={transaction} size='cell' />
            <span>{shownCategory}</span>
          </Fragment>,
          <span key='account'>{account}</span>,
        ]}
        value={
          <span className={cn('flex flex-col items-end', leftOut && 'text-ink-quiet')}>
            <span className={cn(leftOut && 'line-through')}>
              {signedAmount(amount, transaction.currency)}
            </span>
          </span>
        }
        incoming={incoming && !leftOut}
        data-transaction-row
      />
    </li>
  );
}
