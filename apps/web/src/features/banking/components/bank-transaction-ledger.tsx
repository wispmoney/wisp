import type {BankTransaction, BankTransactionDayTotal} from '@wisp/contracts';
import {format, isThisYear, isToday, isYesterday, parseISO} from 'date-fns';
import {CircleSlash2, EyeOff, StickyNote} from 'lucide-react';
import type {ReactNode} from 'react';

import {CurrencyAmount} from '@/components/shared/currency-amount';
import {Checkbox} from '@/components/ui/checkbox';
import {Tooltip, TooltipContent, TooltipPortal, TooltipTrigger} from '@/components/ui/tooltip';
import {Bone, LoadingLabel, TextBone} from '@/features/dashboard/components/loading';
import {useLongPress} from '@/hooks/use-long-press';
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
import {TagPill} from './tag-pill';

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
  /** While rows are picked, or a phone is in Select mode, a press picks a row instead of opening it. */
  picking: boolean;
};

const LEDGER_LIST = 'divide-y divide-border/60';
const DAY_HEADING =
  'flex items-baseline justify-between gap-3 border-b border-border/60 px-4 pt-2 pb-1 text-body-small';
const ROW = 'grid grid-cols-[auto_minmax(0,1fr)]';
const ROW_LEAD = 'grid place-items-center pl-4';
const ROW_TILE = '@2xl:size-6';
// One set of tracks for every row, so Category sits in the same place with or without accounts.
const ROW_BODY =
  'grid min-h-15 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 pr-4 pl-3 @2xl:min-h-11 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,2fr)_9rem] @2xl:py-1';
/** More rows than the tallest screen shows; the page clips them to the room the list has. */
const SKELETON_DAYS = [3, 5, 4, 6, 2, 5, 4, 3, 6, 4, 5, 3];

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
    <LedgerRow
      key={transaction.id}
      transaction={transaction}
      showDate={!groupByDay}
      account={accountLabel(transaction)}
      selected={transaction.id === selectedId}
      onSelect={onTransactionSelect}
      selection={selection}
    />
  );

  if (!groupByDay) {
    return (
      <div className='@container -mx-4' data-testid='bank-transaction-ledger'>
        <ul aria-label='Transactions' className={cn(LEDGER_LIST, 'border-t border-border/60')}>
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
    <div className='@container -mx-4 grid gap-2' data-testid='bank-transaction-ledger'>
      {[...days].map(([day, rows]) => {
        const label = formatLedgerDay(day);
        const totals = dayTotals?.get(day);
        return (
          <section key={day} aria-label={label}>
            <div
              className={cn(
                DAY_HEADING,
                'sticky top-(--pinned-top) z-5 bg-background text-muted-foreground [@media(max-height:30rem)]:static',
              )}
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

/** The list while it loads: day headings and rows of the sizes and columns the loaded ones take. */
export function BankTransactionLedgerSkeleton() {
  const {accounts} = useActiveBankAccounts();
  const showAccount = accounts.length > 1;
  return (
    <div className='@container -mx-4 grid gap-2' aria-busy='true'>
      <LoadingLabel>Loading transactions</LoadingLabel>
      {SKELETON_DAYS.map((count, index) => (
        <div key={index} aria-hidden='true'>
          <div className={DAY_HEADING}>
            <span>
              <TextBone className='w-[8em]' />
            </span>
            <span>
              <TextBone className='w-[5em]' />
            </span>
          </div>
          <ul className={LEDGER_LIST}>
            {Array.from({length: count}, (_, row) => (
              <li key={row} className={ROW}>
                <span className={ROW_LEAD}>
                  <Bone className={cn('size-9 rounded-full', ROW_TILE)} />
                </span>
                <span className={ROW_BODY}>
                  <span className='min-w-0'>
                    <span className='block text-body'>
                      <TextBone className='w-[9em]' />
                    </span>
                    <span className='block text-body-small @2xl:hidden'>
                      <TextBone className='w-[6em]' />
                    </span>
                  </span>
                  <span className='hidden text-body-small @2xl:block'>
                    <TextBone className='w-[8em]' />
                  </span>
                  <span className='hidden text-body-small @2xl:block'>
                    {showAccount && <TextBone className='w-[7em]' />}
                  </span>
                  <span className='text-right text-body'>
                    <TextBone className='w-[4em]' />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** A note icon and the row's first tag, with how many more it has; both give way to the title. */
function NoteAndTagMarks({transaction}: {transaction: BankTransaction}) {
  const [first, ...more] = transaction.tags;
  if (!transaction.note && !first) return null;
  // The least the marks need: the note icon, and a tag's dot with its "+19" when the name is cut to nothing.
  const room = transaction.note
    ? {few: 'min-w-10', many: 'min-w-17'}
    : {few: 'min-w-5', many: 'min-w-12'};
  return (
    <span
      className={cn(
        'flex items-center gap-1',
        first ? room[more.length > 0 ? 'many' : 'few'] : 'shrink-0',
      )}
      data-testid='ledger-row-marks'
    >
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
            <span className='flex min-w-0' data-testid='ledger-row-tags'>
              <TagPill tag={first} more={more.length} />
            </span>
          </TooltipTrigger>
          <TooltipPortal>
            <TooltipContent className='flex max-w-72 flex-wrap gap-1 p-2'>
              {transaction.tags.map((tag) => (
                <TagPill key={tag.id} tag={tag} className='max-w-full' />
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

/**
 * The row's tile, with its checkbox over it. The box shows in the tile's place on a picked row, under the pointer,
 * with keyboard focus on it and, on a touch screen, on every row while rows are being picked. A tap on the tile
 * always reaches the box, so it picks the row.
 */
function RowLead({
  transaction,
  title,
  selection,
}: {
  transaction: BankTransaction;
  title: string;
  selection?: LedgerSelection;
}) {
  const tile = (
    <MerchantLogoTile
      transaction={transaction}
      className={ROW_TILE}
      iconClassName='size-4 @2xl:size-3'
    />
  );
  if (!selection) return <span className={ROW_LEAD}>{tile}</span>;
  const picked = selection.rows.isSelected(transaction.id);
  return (
    <span className={cn(ROW_LEAD, 'relative')}>
      <span
        className={cn(
          'grid place-items-center',
          picked
            ? 'invisible'
            : 'group-has-[[role=checkbox]:focus-visible]/row:invisible pointer-fine:group-hover/row:invisible',
          selection.picking && 'pointer-coarse:invisible',
        )}
      >
        {tile}
      </span>
      <span
        className={cn(
          ROW_LEAD,
          'absolute inset-0',
          !picked &&
            'opacity-0 group-has-[[role=checkbox]:focus-visible]/row:opacity-100 pointer-fine:group-hover/row:opacity-100',
          selection.picking && 'pointer-coarse:opacity-100',
        )}
      >
        <Checkbox
          checked={picked}
          aria-label={`Select ${title}`}
          // A click carries Shift for a range; the box's own toggle would drop it.
          onClick={(event) => {
            event.preventDefault();
            selection.rows.toggle(transaction.id, {range: event.shiftKey});
          }}
          className='relative border-input after:absolute after:-inset-y-3.5 after:-right-2.5 after:-left-4.5 @2xl:after:-right-1'
        />
      </span>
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
  const waiting = transaction.categoryWaitingUntil !== null;
  // A row to check shows no category: there is no guess to show, and the owner picks one.
  const toCheck = !activity && isToCheck(transaction);
  const categoryLabel = () => {
    if (toCheck) return 'To check';
    if (activity) return activity;
    if (isCategorizing) {
      if (waiting) return null;
      return 'Categorizing…';
    }
    return formatBankTransactionCategory(transaction.category);
  };
  const category = categoryLabel();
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
  const categoryMark = (
    <BankTransactionCategoryIcon
      category={toBankTransactionCategory(transaction.category)}
      activity={Boolean(activity)}
      toCheck={toCheck}
      className='size-4'
      data-testid='ledger-row-category-mark'
    />
  );
  const lineLead = [showDate ? date : null, pending ? 'Pending' : null].filter(Boolean).join(' · ');

  const picked = selection?.rows.isSelected(transaction.id) ?? false;
  const picking = selection?.picking ?? false;
  const longPress = useLongPress(() => {
    selection?.rows.toggle(transaction.id);
  });
  return (
    <li
      data-testid={`bank-transaction-row-${transaction.id}`}
      className={cn(
        // The row with its tile takes the hover and open washes, edge to edge. A held finger picks the row, so it
        // must not select the row's text or open the phone's own menu.
        ROW,
        'group/row items-stretch hover:wash-hover pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]',
        (picked || selected) && 'wash-selection hover:wash-selection-hover',
        // The selection's dock covers the foot of the list, and on phones sits above the tab bar: what the keyboard
        // focuses in a row stops above both.
        picking && '[&_button]:scroll-mb-28',
      )}
    >
      <RowLead transaction={transaction} title={title} selection={selection} />
      {/* The row's visible text is its name, so speech input can say what it shows (WCAG 2.5.3); what the marks stand
          for is added after it. */}
      <button
        type='button'
        aria-current={selected || undefined}
        aria-pressed={picking ? picked : undefined}
        {...longPress.handlers}
        onClick={(event) => {
          if (longPress.endsLongPress()) return;
          if (selection && picking) selection.rows.toggle(transaction.id, {range: event.shiftKey});
          else onSelect(transaction.id, event.currentTarget);
        }}
        className={cn(
          ROW_BODY,
          'text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        )}
      >
        <div className='min-w-0'>
          <p
            className={cn(
              'flex min-w-0 items-center gap-1.5 text-body',
              leftOut && 'text-muted-foreground',
            )}
          >
            <span className='truncate'>{title}</span>
            {lineLead && (
              <span className='hidden shrink-0 text-body-small text-muted-foreground @2xl:inline'>
                {lineLead}
              </span>
            )}
            <NoteAndTagMarks transaction={transaction} />
          </p>
          <p
            // One line: anything that wraps past it is clipped, which is how an account with no room leaves the line.
            className='flex h-5 min-w-0 flex-wrap items-center gap-x-1 overflow-hidden text-body-small text-muted-foreground @2xl:hidden'
            data-testid='ledger-row-meta'
          >
            {/* The date, status and category never wrap: together they stay on the line, and the category is cut short
                only when they alone are wider than it. The account after them gives way first, and leaves the line when
                under 4rem would be left for it. */}
            <span className='flex max-w-full min-w-0 items-center gap-x-1'>
              {showDate && <span className='shrink-0'>{date} ·</span>}
              {pending && <span className='shrink-0'>Pending ·</span>}
              {categoryMark}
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
        </div>
        <p
          className={cn(
            'hidden min-w-0 items-center gap-2 text-body-small text-muted-foreground @2xl:flex',
            toCheck && 'text-warning',
          )}
          data-testid='ledger-row-category'
        >
          {categoryMark}
          <span className='flex min-w-0 whitespace-pre'>{categoryText}</span>
        </p>
        {account ? (
          <p
            className='hidden truncate text-body-small text-muted-foreground @2xl:block'
            data-testid='ledger-row-account'
          >
            {account}
          </p>
        ) : (
          <span aria-hidden='true' className='hidden @2xl:block' />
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
    </li>
  );
}
