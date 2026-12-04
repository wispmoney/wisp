import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {format, isThisYear, isToday, isYesterday, parseISO} from 'date-fns';
import {CircleSlash2, EyeOff, StickyNote} from 'lucide-react';
import type {ReactNode} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Tooltip, TooltipContent, TooltipPortal, TooltipTrigger} from '@/components/ui/tooltip';
import type {RowSelection} from '@/hooks/use-row-selection';
import {cn} from '@/utils/cn';

import {useActiveBankAccounts} from '../api/use-active-bank-accounts';
import {
  formatBankTransactionActivity,
  formatBankTransactionCategory,
  formatBankTransactionCompactDate,
  isPendingBankTransaction,
  isToCheck,
  resolveBankTransactionAccountLabel,
  resolveBankTransactionDisplayTitle,
  toBankTransactionCategory,
} from '../utils/formatters';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {MerchantLogoTile} from './merchant-logo-tile';

type LedgerProps = {
  transactions: BankTransaction[];
  groupByDay: boolean;
  empty: ReactNode;
  onTransactionSelect: (id: BankTransaction['id'], trigger: HTMLButtonElement) => void;
  selectedId?: BankTransaction['id'];
  dayTotals?: Map<string, BankTransactionDayTotal & {currency: string}>;
  selection?: LedgerSelection;
};

type LedgerSelection = {
  rows: RowSelection;
  picking: boolean;
  matching: number;
  filtered: boolean;
};

/**
 * A run of rows: a card on wider screens; on a phone it runs edge to edge, without side borders or corners, so the rows
 * keep the page's 16px inset and their names get the width the card's own border and padding took.
 */
const LEDGER_LIST =
  'divide-y divide-border/60 overflow-hidden rounded-lg border bg-card max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0';

const dayOf = (transaction: BankTransaction) => transaction.date ?? '';

function formatLedgerDay(value: string) {
  if (!value) return 'No date';
  const date = parseISO(value);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, isThisYear(date) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy');
}

function DayTotal({day}: {day: BankTransactionDayTotal & {currency: string}}) {
  const spent = Number(day.spending) !== 0;
  const earned = Number(day.income) !== 0;
  if (!spent && !earned) return null;
  return (
    <p className='shrink-0' data-testid='ledger-day-total'>
      <span className='sr-only'>Day total </span>
      {spent && <CurrencyAmount amount={-Number(day.spending)} currency={day.currency} />}
      {spent && earned && ' · '}
      {earned && <CurrencyAmount amount={Number(day.income)} currency={day.currency} />}
    </p>
  );
}

export function BankTransactionLedger({
  transactions,
  groupByDay,
  empty,
  onTransactionSelect,
  selectedId,
  dayTotals,
  selection,
}: LedgerProps) {
  const {accounts, needsAccountName} = useActiveBankAccounts();
  const showAccount = accounts.length > 1;

  if (transactions.length === 0) return empty;

  // The bank names the account unless it holds several in one currency; then the account's own name does.
  const accountLabel = (transaction: BankTransaction) => {
    if (!showAccount) return null;
    return needsAccountName(transaction.bankAccountId)
      ? resolveBankTransactionAccountLabel(transaction)
      : transaction.bankName;
  };
  const row = (transaction: BankTransaction) => (
    <li key={transaction.id} data-testid={`bank-transaction-row-${transaction.id}`}>
      <LedgerRow
        transaction={transaction}
        showDate={!groupByDay}
        account={accountLabel(transaction)}
        selected={transaction.id === selectedId}
        onSelect={onTransactionSelect}
        selection={selection}
      />
    </li>
  );
  const header = selection && (
    <SelectAllRow
      selection={selection.rows}
      count={transactions.length}
      matching={selection.matching}
      filtered={selection.filtered}
    />
  );

  if (!groupByDay) {
    return (
      <div className='@container grid gap-1.5' data-testid='bank-transaction-ledger'>
        {header}
        <ul aria-label='Transactions' className={LEDGER_LIST}>
          {transactions.map(row)}
        </ul>
      </div>
    );
  }

  const days = new Map<string, BankTransaction[]>();
  for (const transaction of transactions) {
    const day = dayOf(transaction);
    days.set(day, [...(days.get(day) ?? []), transaction]);
  }

  return (
    // The rows lay out by the list's own width, which the rail beside it narrows.
    <div className='@container grid gap-5' data-testid='bank-transaction-ledger'>
      {header}
      {[...days].map(([day, rows]) => {
        const label = formatLedgerDay(day);
        const totals = dayTotals?.get(day);
        return (
          <section key={day} aria-label={label} className='grid gap-1.5'>
            {/* Its margins cancel the padding that covers the rows scrolling under it. */}
            <div
              className='sticky top-(--pinned-top) z-5 -mx-1 -my-1.5 flex items-baseline justify-between gap-3 bg-background px-2 py-1.5 text-body-small text-muted-foreground max-sm:-mx-4 max-sm:px-4 [@media(max-height:30rem)]:static'
              data-testid='ledger-day-label'
            >
              <h2 className='min-w-0 truncate font-medium'>{label}</h2>
              {totals && <DayTotal day={totals} />}
            </div>
            <ul className={LEDGER_LIST}>{rows.map(row)}</ul>
          </section>
        );
      })}
    </div>
  );
}

function SelectAllRow({
  selection,
  count,
  matching,
  filtered,
}: {
  selection: RowSelection;
  count: number;
  matching: number;
  filtered: boolean;
}) {
  const picked = selection.selectedIds.length;
  const pickLabel = matching > count ? `Select ${count} shown` : `Select all ${count}`;
  const label = selection.allMatching
    ? `All ${matching} selected`
    : picked > 0
      ? `${picked} of ${count} selected`
      : pickLabel;
  return (
    <div className='flex flex-wrap items-center gap-x-4 px-3 text-body-small text-muted-foreground max-sm:px-0'>
      <label className='flex min-h-8 cursor-pointer items-center gap-3 max-sm:min-h-11 pointer-coarse:min-h-11'>
        <Checkbox
          checked={selection.allSelected ? true : picked > 0 ? 'indeterminate' : false}
          onCheckedChange={() => selection.toggleAll()}
          aria-label={selection.allSelected ? 'Clear the selection' : pickLabel}
          className='border-input'
        />
        <span className='numeric' data-testid='ledger-selection-count'>
          {label}
        </span>
      </label>
      {selection.allSelected && !selection.allMatching && matching > count && (
        <Button
          variant='link'
          onClick={selection.selectAllMatching}
          className='h-auto min-h-8 p-0 text-body-small text-foreground max-sm:min-h-11'
        >
          <span>
            Select all <span className='numeric'>{matching.toLocaleString()}</span>{' '}
            {filtered ? 'matching' : 'transactions'}
          </span>
        </Button>
      )}
    </div>
  );
}

/** A note icon and the row's first tag, with how many more it has; both give way to the title. */
function NoteAndTagMarks({transaction}: {transaction: BankTransaction}) {
  const [first, ...more] = transaction.tags;
  if (!transaction.note && !first) return null;
  return (
    <span className='flex min-w-0 shrink items-center gap-1' data-testid='ledger-row-marks'>
      {transaction.note && (
        <StickyNote
          aria-hidden='true'
          className='size-3.5 shrink-0 text-muted-foreground'
          data-testid='ledger-row-note'
        />
      )}
      {first && (
        // Hover only: the row is the button, and its name already lists every tag.
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className='flex h-4.5 max-w-28 min-w-0 items-center rounded-full bg-secondary px-1.5 text-caption text-secondary-foreground'
              data-testid='ledger-row-tags'
            >
              <span className='truncate'>{first.name}</span>
              {more.length > 0 && <span className='shrink-0 numeric'>&nbsp;+{more.length}</span>}
            </span>
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent className='flex max-w-72 flex-wrap gap-1 p-2'>
              {transaction.tags.map(({id, name}) => (
                <span
                  key={id}
                  className='max-w-full truncate rounded-full bg-secondary px-1.5 text-caption text-secondary-foreground'
                >
                  {name}
                </span>
              ))}
            </TooltipContent>
          </TooltipPortal>
        </Tooltip>
      )}
    </span>
  );
}

function LeftOutTag({hiddenAccount}: {hiddenAccount: boolean}) {
  const Icon = hiddenAccount ? EyeOff : CircleSlash2;
  return (
    <span
      className='inline-flex items-center gap-1 justify-self-end text-caption text-muted-foreground'
      data-testid='ledger-row-left-out'
    >
      <Icon aria-hidden='true' className='size-3 shrink-0' />
      {hiddenAccount ? 'Hidden account' : 'Left out'}
    </span>
  );
}

function LedgerRow({
  transaction,
  showDate,
  account,
  selected,
  onSelect,
  selection,
}: {
  transaction: BankTransaction;
  showDate: boolean;
  account: string | null;
  selected: boolean;
  onSelect: LedgerProps['onTransactionSelect'];
  selection?: LedgerSelection;
}) {
  const title = resolveBankTransactionDisplayTitle(transaction);
  const activity = formatBankTransactionActivity(transaction);
  const isCategorizing =
    !transaction.category && ['PENDING', 'PROCESSING'].includes(transaction.categoryStatus);
  // A sync re-check keeps its earlier category while it waits.
  const waiting = transaction.categoryWaitingUntil !== null;
  // A row to check shows no category: there is no guess to show, and the owner picks one.
  const toCheck = !activity && isToCheck(transaction);
  const category = toCheck
    ? 'To check'
    : activity ||
      (isCategorizing
        ? waiting
          ? null
          : 'Categorizing…'
        : formatBankTransactionCategory(transaction.category));
  const categoryText = (
    <>
      {category && <span className='min-w-0 truncate'>{category}</span>}
      {waiting && (
        <span className='shrink-0' data-testid='ledger-row-waiting'>
          {category ? ' · Waiting' : 'Waiting'}
        </span>
      )}
    </>
  );
  const date = formatBankTransactionCompactDate(dayOf(transaction) || null);
  const pending = isPendingBankTransaction(transaction);
  // A hidden account's rows count in no total either, so they are marked the same way.
  const hiddenAccount = transaction.bankAccountHidden && !transaction.leftOutOfTotals;
  const leftOut = transaction.leftOutOfTotals || transaction.bankAccountHidden;
  // Merchant logos fill most tiles, so the category keeps its own icon beside its name.
  const categoryIcon = (className: string, iconClassName: string) =>
    toCheck ? (
      <span
        aria-hidden='true'
        className={cn('inline-flex shrink-0 items-center justify-center', className)}
      >
        <span className='size-2 rounded-full bg-warning' />
      </span>
    ) : (
      <BankTransactionCategoryIcon
        category={toBankTransactionCategory(transaction.category)}
        activity={Boolean(activity)}
        className={cn('shrink-0', className)}
        iconClassName={iconClassName}
      />
    );
  const counterparty = transaction.counterpartyName?.replace(/\s+/g, ' ').trim();
  const desktopSubline = [
    showDate ? date : null,
    pending ? 'Pending' : null,
    counterparty && counterparty !== title ? counterparty : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const picked = selection?.rows.isSelected(transaction.id) ?? false;
  const row = (
    // The row's visible text is its name, so speech input can say what it shows (WCAG 2.5.3); what the marks stand for
    // is added after it.
    <button
      type='button'
      aria-current={selected || undefined}
      aria-pressed={selection?.picking ? picked : undefined}
      onClick={(event) => {
        if (selection?.picking) selection.rows.toggle(transaction.id, {range: event.shiftKey});
        else onSelect(transaction.id, event.currentTarget);
      }}
      className={cn(
        // The row fills its card edge to edge, so hover and the click target do too; the card clips the corners and
        // the focus ring sits inside the row. One set of tracks for every list, so Category sits in the same place with or without accounts.
        'grid min-h-15 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:px-4 @3xl:grid-cols-[auto_minmax(0,3fr)_minmax(0,2fr)_minmax(0,2fr)_9rem]',
        // The box sits in its own cell before the row, and the row with the box takes the hover and open washes.
        selection
          ? 'pl-0 max-sm:pl-0'
          : 'hover:wash-hover aria-current:selected-edge aria-current:wash-selection aria-current:hover:wash-selection-hover',
      )}
    >
      <MerchantLogoTile transaction={transaction} />
      <div className='min-w-0'>
        <p
          className={cn(
            'flex min-w-0 items-center gap-1.5 text-body',
            leftOut && 'text-muted-foreground',
          )}
        >
          <span className='truncate'>{title}</span>
          <NoteAndTagMarks transaction={transaction} />
        </p>
        <p
          // One line: anything that wraps past it is clipped, which is how an account with no room leaves the line.
          className='flex h-5 min-w-0 flex-wrap items-center gap-x-1 overflow-hidden text-body-small text-muted-foreground @3xl:hidden'
          data-testid='ledger-row-meta'
        >
          {/* The date, status and category never wrap: together they stay on the line, and the category is cut short
              only when they alone are wider than it. The account after them gives way first, and leaves the line when
              under 4rem would be left for it. */}
          <span className='flex max-w-full min-w-0 items-center gap-x-1'>
            {showDate && <span className='shrink-0'>{date} ·</span>}
            {pending && <span className='shrink-0'>Pending ·</span>}
            {categoryIcon('h-4 w-4', 'h-2.5 w-2.5')}
            <span
              className={cn('flex min-w-0 whitespace-pre', toCheck && 'text-warning')}
              data-testid='ledger-row-meta-category'
            >
              {categoryText}
            </span>
          </span>
          {account && (
            <span
              className='min-w-16 flex-1 basis-0 truncate'
              data-testid='ledger-row-meta-account'
            >
              · {account}
            </span>
          )}
        </p>
        {desktopSubline && (
          <p className='hidden h-5 min-w-0 items-center text-body-small text-muted-foreground @3xl:flex'>
            <span className='truncate'>{desktopSubline}</span>
          </p>
        )}
      </div>
      <p
        className={cn(
          'hidden min-w-0 items-center gap-2 text-body-small text-muted-foreground @3xl:flex',
          toCheck && 'text-warning',
        )}
        data-testid='ledger-row-category'
      >
        {categoryIcon('h-5 w-5', 'h-3 w-3')}
        <span className='flex min-w-0 whitespace-pre'>{categoryText}</span>
      </p>
      {account ? (
        <p
          className='hidden truncate text-body-small text-muted-foreground @3xl:block'
          data-testid='ledger-row-account'
        >
          {account}
        </p>
      ) : (
        <span aria-hidden='true' className='hidden @3xl:block' />
      )}
      <span className='grid'>
        <span
          className={cn(
            'text-right text-body whitespace-nowrap',
            // Counted in no total: struck through and quiet, income too.
            leftOut && 'line-through *:text-muted-foreground',
          )}
          data-testid='ledger-row-amount'
        >
          <CurrencyAmount amount={Number(transaction.amount)} currency={transaction.currency} />
        </span>
        {leftOut && <LeftOutTag hiddenAccount={hiddenAccount} />}
      </span>
      {(transaction.note || transaction.tags.length > 0) && (
        <span className='sr-only'>
          {transaction.note ? ', with a note' : ''}
          {transaction.tags.length > 0
            ? `, tagged ${transaction.tags.map(({name}) => name).join(', ')}`
            : ''}
        </span>
      )}
    </button>
  );
  if (!selection) return row;

  return (
    <div
      className={cn(
        'group/row grid grid-cols-[auto_minmax(0,1fr)] items-stretch hover:wash-hover',
        (picked || selected) && 'wash-selection hover:wash-selection-hover',
        selected && 'selected-edge',
      )}
    >
      <span className='flex items-center pr-3 pl-3 max-sm:pr-2 max-sm:pl-4'>
        <Checkbox
          checked={picked}
          aria-label={`Select ${title}`}
          // A click carries Shift for a range; the box's own toggle would drop it.
          onClick={(event) => {
            event.preventDefault();
            selection.rows.toggle(transaction.id, {range: event.shiftKey});
          }}
          className='relative border-input after:absolute after:-inset-3.5'
        />
      </span>
      {row}
    </div>
  );
}
