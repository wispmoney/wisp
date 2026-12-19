import type {UseQueryResult} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';
import {endOfMonth, format, parseISO, startOfMonth} from 'date-fns';

import {Button} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {RowBones} from '@/components/core/row-bones';
import {LoadErrorState} from '@/components/shared/state-message';
import type {CorrectionPhase} from '@/features/banking/api/use-category-correction';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  resolveBankTransactionDisplayTitle,
  toBankTransactionCategory,
} from '@/features/banking/utils/formatters';
import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {useLocalDate} from '@/hooks/use-local-date';
import {formatCurrency} from '@/utils/format-currency';

import {shortDate, signedAmount} from '../../utils/lines';
import {CategoryChoiceMark} from './category-step';

type Impact = UseQueryResult<BankTransactionCategoryImpact, Error>;

const UNCATEGORIZED = 'UNCATEGORIZED';

export function ReviewStep({
  transaction,
  category,
  impact,
  ticked,
  phase,
  onTick,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  impact: Impact;
  ticked: string[];
  phase: CorrectionPhase;
  onTick: (ticked: string[]) => void;
}) {
  const rows = impact.data?.transactions.filter(({id}) => id !== transaction.id) ?? [];
  const busy = phase === 'saving' || phase === 'checking';
  const toggle = (id: string, on: boolean) =>
    onTick(on ? [...ticked, id] : ticked.filter((other) => other !== id));
  return (
    <div className='flex flex-col gap-5' inert={busy || undefined}>
      <div className='flex items-center gap-3 pt-1'>
        <CategoryChoiceMark category={category} size='row' />
        <span className='min-w-0'>
          <span className='block font-display text-target text-ink'>
            {formatBankTransactionCategory(category)}
          </span>
          <span className='mt-0.5 block truncate text-detail text-ink-quiet'>
            {resolveBankTransactionDisplayTitle(transaction)} ·{' '}
            {formatBankTransactionDate(transaction.date)}
          </span>
        </span>
      </div>
      <PhaseNote phase={phase} />
      <EffectPreview
        transaction={transaction}
        category={category}
        others={rows.filter(({id}) => ticked.includes(id))}
      />
      {impact.isPending && <RowBones count={2} />}
      {impact.isError && (
        <LoadErrorState
          size='section'
          title="Couldn't find similar transactions"
          error={impact.error}
          onRetry={() => impact.refetch()}
        />
      )}
      {rows.length > 0 && (
        <div role='group' aria-labelledby='similar-heading' className='flex flex-col'>
          <h3 id='similar-heading' className='text-group text-ink-quiet'>
            {rows.length} similar {rows.length === 1 ? 'transaction' : 'transactions'}
          </h3>
          <p className='mt-0.5 mb-1.5 text-detail text-ink-quiet'>
            {impact.data?.action === 'RECHECK'
              ? 'Tick the ones to categorize again automatically.'
              : `Tick the ones that are ${formatBankTransactionCategory(category)} too.`}
          </p>
          {rows.map((row) => (
            <Checkbox
              key={row.id}
              checked={ticked.includes(row.id)}
              onCheckedChange={(on) => toggle(row.id, on)}
            >
              <span className='flex min-w-0 items-baseline gap-3'>
                <span className='min-w-0 flex-1 truncate'>
                  {shortDate(row.transactionDate ?? row.bookingDate, true)} ·{' '}
                  {row.category ? formatBankTransactionCategory(row.category) : 'Uncategorized'}
                </span>
                <span className='shrink-0 tabular-nums'>
                  {signedAmount(Number(row.amount), row.currency)}
                </span>
              </span>
            </Checkbox>
          ))}
          {impact.data && impact.data.total > impact.data.transactions.length && (
            <p className='mt-2 text-detail text-ink-quiet'>
              Showing the newest {impact.data.transactions.length} of {impact.data.total}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PhaseNote({phase}: {phase: CorrectionPhase}) {
  const text = {
    idle: null,
    saving: null,
    checking: 'Lost the connection. Checking whether the change was saved…',
    failed: "Couldn't save the change. Nothing was changed.",
    unreachable: "Can't reach Wisp, so it isn't known whether the change was saved.",
  }[phase];
  return (
    <p role='status' className='text-detail text-negative empty:hidden'>
      {text}
    </p>
  );
}

export function UpdateButton({
  count,
  phase,
  onUpdate,
  onCheck,
}: {
  count: number;
  phase: CorrectionPhase;
  onUpdate: () => void;
  onCheck: () => void;
}) {
  const label = `Update ${count} ${count === 1 ? 'transaction' : 'transactions'}`;
  if (phase === 'unreachable')
    return (
      <Button className='w-full' onClick={onCheck}>
        Check again
      </Button>
    );
  return (
    <Button
      className='w-full'
      busy={phase === 'saving' || phase === 'checking'}
      busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
      onClick={onUpdate}
    >
      {phase === 'failed' ? 'Try again' : label}
    </Button>
  );
}

type Moved = {amount: number; from: string};

const counted = (transaction: BankTransaction) =>
  Number(transaction.amount) < 0 &&
  !transaction.leftOutOfTotals &&
  !transaction.bankAccountHidden &&
  transaction.cashFlowTreatment !== 'INTERNAL' &&
  transaction.amountInBaseCurrency !== null;

function EffectPreview({
  transaction,
  category,
  others,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  others: BankTransactionCategoryImpact['transactions'];
}) {
  const today = useLocalDate();
  const day = transaction.date ?? today;
  const month = parseISO(day);
  const from = format(startOfMonth(month), 'yyyy-MM-dd');
  const end = format(endOfMonth(month), 'yyyy-MM-dd');
  const {breakdown} = useGetBankTransactionBreakdown(
    'month',
    'category',
    from,
    end < today ? end : today,
    today,
  );
  if (!counted(transaction) || !breakdown?.baseCurrency) return null;
  const currency = breakdown.baseCurrency;
  const moved: Moved[] = [
    {
      amount: -Number(transaction.amountInBaseCurrency),
      from: toBankTransactionCategory(transaction.category) ?? UNCATEGORIZED,
    },
    ...others
      .filter((row) => {
        const date = row.transactionDate ?? row.bookingDate;
        return (
          Number(row.amount) < 0 &&
          row.currency === currency &&
          date !== null &&
          date >= from &&
          date <= end
        );
      })
      .map((row) => ({
        amount: -Number(row.amount),
        from: toBankTransactionCategory(row.category) ?? UNCATEGORIZED,
      })),
  ].filter((row) => row.from !== category);
  if (moved.length === 0) return null;

  const period = breakdown.periods.find((candidate) => candidate.start === from);
  const before = new Map(period?.parts.map((part) => [part.key, Number(part.amount)]));
  const after = new Map(before);
  for (const row of moved) {
    after.set(row.from, (after.get(row.from) ?? 0) - row.amount);
    after.set(category, (after.get(category) ?? 0) + row.amount);
  }
  const keys = [category, ...new Set(moved.map((row) => row.from))];
  const largest = Math.max(...keys.flatMap((key) => [before.get(key) ?? 0, after.get(key) ?? 0]));
  return (
    <section aria-labelledby='effect-heading' className='flex flex-col gap-3'>
      <h3 id='effect-heading' className='text-group text-ink-quiet'>
        {format(month, 'MMMM yyyy')} · Spending
      </h3>
      {keys.map((key) => {
        const was = before.get(key) ?? 0;
        const will = after.get(key) ?? 0;
        const meta = key === UNCATEGORIZED ? null : BANK_TRANSACTION_CATEGORY_META[key as BankTransactionCategory];
        return (
          <div key={key} data-testid={`effect-${key}`} className='flex items-center gap-3'>
            <CategoryChoiceMark
              category={key === UNCATEGORIZED ? null : (key as BankTransactionCategory)}
            />
            <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
              <span className='flex items-baseline justify-between gap-3 text-choice'>
                <span className='truncate'>
                  {key === UNCATEGORIZED
                    ? 'Uncategorized'
                    : formatBankTransactionCategory(key)}
                </span>
                <span className='shrink-0 tabular-nums'>
                  <span className='text-detail text-ink-quiet'>{formatCurrency(was, currency)}</span>
                  <span aria-hidden className='text-ink-quiet'>
                    {' → '}
                  </span>
                  <span className='sr-only'> becomes </span>
                  <span className='font-semibold'>{formatCurrency(will, currency)}</span>
                </span>
              </span>
              <span aria-hidden className='h-impact-track overflow-hidden rounded-full bg-surface'>
                <span
                  className='block h-full rounded-full'
                  style={{
                    width: `${largest > 0 ? (Math.max(0, will) / largest) * 100 : 0}%`,
                    backgroundColor: meta?.color ?? 'var(--color-ink-quiet)',
                  }}
                />
              </span>
            </span>
          </div>
        );
      })}
    </section>
  );
}
