import type {UseQueryResult} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';
import {format} from 'date-fns';
import {useState} from 'react';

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
import {useIsOnline} from '@/hooks/use-connection';
import {formatCurrency} from '@/utils/format-currency';

import {shortDate, signedAmount} from '../../utils/lines';
import {CategoryChoiceMark} from './category-step';
import {OfflineNote} from './offline-note';
import type {useMonthSpending} from './use-month-spending';

type Impact = UseQueryResult<BankTransactionCategoryImpact, Error>;
type Spending = ReturnType<typeof useMonthSpending>;

const UNCATEGORIZED = 'UNCATEGORIZED';

export function ReviewStep({
  transaction,
  category,
  impact,
  spending,
  ticked,
  phase,
  onTick,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  impact: Impact;
  spending: Spending;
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
      <EffectPreview
        transaction={transaction}
        category={category}
        spending={spending}
        others={impact.data?.action === 'APPLY' ? rows.filter(({id}) => ticked.includes(id)) : []}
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

const PHASE_NOTES: Record<CorrectionPhase, string | null> = {
  idle: null,
  saving: null,
  checking: null,
  failed: "Couldn't save the change. Nothing was changed.",
  unreachable: "Can't reach Wisp to check whether the change was saved.",
};

function PhaseNote({phase}: {phase: CorrectionPhase}) {
  const busy = phase === 'saving' || phase === 'checking';
  const [settled, setSettled] = useState(phase);
  const [wasBusy, setWasBusy] = useState(busy);
  const [attempt, setAttempt] = useState(0);
  if (!busy && settled !== phase) setSettled(phase);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (!busy) setAttempt(attempt + 1);
  }
  return (
    <>
      <p role='status' className='sr-only'>
        {phase === 'checking'
          ? 'Lost the connection. Checking whether the change was saved…'
          : null}
      </p>
      <p key={attempt} role='alert' className='text-detail text-negative empty:hidden'>
        {PHASE_NOTES[busy ? settled : phase]}
      </p>
    </>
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
  const online = useIsOnline();
  const label = `Update ${count} ${count === 1 ? 'transaction' : 'transactions'}`;
  return (
    <div className='flex w-full flex-col gap-2'>
      {phase === 'unreachable' ? (
        <Button className='w-full' disabled={!online} onClick={onCheck}>
          Check again
        </Button>
      ) : (
        <Button
          className='w-full'
          disabled={!online && phase !== 'saving' && phase !== 'checking'}
          busy={phase === 'saving' || phase === 'checking'}
          busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
          onClick={onUpdate}
        >
          {phase === 'failed' ? 'Try again' : label}
        </Button>
      )}
      {!online && phase !== 'saving' && phase !== 'checking' ? (
        <OfflineNote>{"You're offline. Connect to the internet to save this change."}</OfflineNote>
      ) : (
        <PhaseNote phase={phase} />
      )}
    </div>
  );
}

type Move = {amount: number; from: string | null; to: string | null};

const counted = (transaction: BankTransaction) =>
  !transaction.leftOutOfTotals &&
  !transaction.bankAccountHidden &&
  transaction.cashFlowTreatment !== 'INTERNAL' &&
  transaction.amountInBaseCurrency !== null;

function spendingKey(amount: number, category: string | null) {
  if (amount >= 0 && category !== 'REFUND') return null;
  const known = toBankTransactionCategory(category);
  return !known || known === 'NEEDS_REVIEW' ? UNCATEGORIZED : known;
}

const move = (amount: number, current: string | null, target: BankTransactionCategory): Move => ({
  amount: -amount,
  from: spendingKey(amount, current),
  to: spendingKey(amount, target),
});

function EffectPreview({
  transaction,
  category,
  spending,
  others,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  spending: Spending;
  others: BankTransactionCategoryImpact['transactions'];
}) {
  const {breakdown, isPending, isError, refetch, month, from, end} = spending;
  const own = counted(transaction)
    ? [move(Number(transaction.amountInBaseCurrency), transaction.category, category)]
    : [];
  if (own.every((row) => row.from === row.to) && others.length === 0) return null;
  if (isPending) return <RowBones count={2} />;
  if (isError || !breakdown?.baseCurrency)
    return (
      <p className='flex flex-wrap items-center gap-x-3 border-t border-rule pt-4 text-detail text-ink-quiet'>
        {"Couldn't load this month's spending, so its effect isn't shown."}
        <Button variant='text' className='mx-0' onClick={() => void refetch()}>
          Try again
        </Button>
      </p>
    );
  const currency = breakdown.baseCurrency;
  const moves = [
    ...own,
    ...others
      .filter((row) => {
        const date = row.transactionDate ?? row.bookingDate;
        return (
          !row.leftOutOfTotals &&
          row.currency === currency &&
          date !== null &&
          date >= from &&
          date <= end
        );
      })
      .map((row) => move(Number(row.amount), row.category, category)),
  ].filter((row) => row.from !== row.to);
  if (moves.length === 0) return null;

  const period = breakdown.periods.find((candidate) => candidate.start === from);
  const before = new Map(period?.parts.map((part) => [part.key, Number(part.amount)]));
  const after = new Map(before);
  for (const row of moves) {
    if (row.from) after.set(row.from, (after.get(row.from) ?? 0) - row.amount);
    if (row.to) after.set(row.to, (after.get(row.to) ?? 0) + row.amount);
  }
  const keys = [
    ...new Set(moves.flatMap((row) => (row.from ? [row.from] : []))),
    ...(moves.some((row) => row.to) ? [category] : []),
  ].filter((key, index, all) => all.indexOf(key) === index);
  const largest = Math.max(...keys.flatMap((key) => [before.get(key) ?? 0, after.get(key) ?? 0]));
  return (
    <section
      aria-labelledby='effect-heading'
      className='flex flex-col gap-2.5 border-t border-rule pt-4'
    >
      <h3 id='effect-heading' className='text-effect-heading text-ink-quiet'>
        {format(month, 'MMMM yyyy')} · All visible accounts
      </h3>
      {keys.map((key) => {
        const was = before.get(key) ?? 0;
        const will = after.get(key) ?? 0;
        const meta =
          key === UNCATEGORIZED
            ? null
            : BANK_TRANSACTION_CATEGORY_META[key as BankTransactionCategory];
        return (
          <div key={key} data-testid={`effect-${key}`} className='flex items-center gap-3'>
            <CategoryChoiceMark
              category={key === UNCATEGORIZED ? null : (key as BankTransactionCategory)}
              size='effect'
            />
            <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
              <span className='flex items-baseline justify-between gap-3 text-choice'>
                <span className='truncate'>
                  {key === UNCATEGORIZED ? 'Uncategorized' : formatBankTransactionCategory(key)}
                </span>
                <span className='shrink-0 tabular-nums'>
                  <span className='text-effect-before text-ink-quiet'>
                    {formatCurrency(was, currency)}
                  </span>
                  <span aria-hidden className='text-ink-quiet'>
                    {' → '}
                  </span>
                  <span className='sr-only'> becomes </span>
                  <span className='text-effect-after text-ink'>
                    {formatCurrency(will, currency)}
                  </span>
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
