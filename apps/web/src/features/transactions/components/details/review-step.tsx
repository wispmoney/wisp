import type {UseQueryResult} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';
import {ArrowRight} from 'lucide-react';
import {Fragment} from 'react';

import {Button} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {FailedLoad} from '@/components/core/failed-load';
import {LineBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {CommitButton} from '@/components/shared/commit-button';
import type {CorrectionPhase} from '@/features/banking/api/use-category-correction';
import {categoryMark} from '@/features/banking/utils/bank-transaction-category-meta';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  resolveBankTransactionDisplayTitle,
  toBankTransactionCategory,
} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import {formatCurrency, signedAmount} from '@/utils/format-currency';
import {groupBy} from '@/utils/group-by';

import {correctionFailure} from '../../utils/details';
import {shortDate} from '../../utils/lines';
import {CategoryChoiceMark, ChosenCategory} from './category-step';
import {useMonthSpending} from './use-month-spending';

type Impact = UseQueryResult<BankTransactionCategoryImpact, Error>;

type ImpactRow = BankTransactionCategoryImpact['transactions'][number];

const UNCATEGORIZED = 'UNCATEGORIZED';

function presentCategory(category: string | null) {
  const known = toBankTransactionCategory(category);
  return !known || known === 'NEEDS_REVIEW' ? UNCATEGORIZED : known;
}

function groupLabel(category: string, count: number, isCut: boolean) {
  const those = isCut ? `The ${count.toLocaleString()} shown` : `All ${count.toLocaleString()}`;
  return category === UNCATEGORIZED
    ? `${those} uncategorized`
    : `${those} in ${formatBankTransactionCategory(category)}`;
}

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
  const online = useIsOnline();
  const failure = useHeldFailure(impact);
  const busy = phase === 'saving' || phase === 'checking';
  const isSent = phase === 'checking' || phase === 'unreachable';
  const groups = [...groupBy(rows, ({category}) => presentCategory(category))].sort(
    ([, a], [, b]) => b.length - a.length,
  );
  const isCut = impact.data !== undefined && impact.data.total > impact.data.transactions.length;
  const toggle = (chosen: ImpactRow[], on: boolean) => {
    const ids = new Set(chosen.map(({id}) => id));
    onTick([...ticked.filter((id) => !ids.has(id)), ...(on ? ids : [])]);
  };
  return (
    <div className='flex flex-col gap-5' inert={busy || undefined}>
      <ChosenCategory category={category}>
        {resolveBankTransactionDisplayTitle(transaction)} ·{' '}
        {formatBankTransactionDate(transaction.date)}
      </ChosenCategory>
      <EffectPreview
        transaction={transaction}
        category={category}
        others={impact.data?.action === 'APPLY' ? rows.filter(({id}) => ticked.includes(id)) : []}
      />
      {impact.isPending && !impact.isPaused && !failure && <RowBones count={2} />}
      {failure && online && (
        <FailedLoad titleAs='h3' title="Couldn't find similar transactions" failure={failure} />
      )}
      {rows.length > 0 && (
        <div role='group' aria-labelledby='similar-heading' className='flex flex-col'>
          <h3 id='similar-heading' className='font-text text-group text-ink-quiet'>
            {rows.length} similar {rows.length === 1 ? 'transaction' : 'transactions'}
          </h3>
          <p className='mt-0.5 mb-1.5 text-detail text-ink-quiet'>
            {impact.data?.action === 'RECHECK'
              ? 'Tick the ones to categorize again automatically.'
              : `Tick the ones that are ${formatBankTransactionCategory(category)} too.`}
          </p>
          {groups.map(([from, group]) => (
            <Fragment key={from}>
              {group.length > 1 && (
                <Checkbox
                  checked={group.every(({id}) => ticked.includes(id))}
                  disabled={isSent}
                  onCheckedChange={(on) => toggle(group, on)}
                >
                  {groupLabel(from, group.length, isCut)}
                </Checkbox>
              )}
              {group.map((row) => (
                <Checkbox
                  key={row.id}
                  checked={ticked.includes(row.id)}
                  disabled={isSent}
                  onCheckedChange={(on) => toggle([row], on)}
                >
                  <span className='flex min-w-0 flex-wrap items-baseline justify-between gap-x-3'>
                    <span className='min-w-0 wrap-anywhere'>
                      {shortDate(row.date, true)} ·{' '}
                      {row.category ? formatBankTransactionCategory(row.category) : 'Uncategorized'}
                    </span>
                    <span className='ml-auto whitespace-nowrap tabular-nums'>
                      {signedAmount(Number(row.amount), row.currency)}
                    </span>
                  </span>
                </Checkbox>
              ))}
            </Fragment>
          ))}
          {impact.data && isCut && (
            <p className='mt-2 text-detail text-ink-quiet'>
              Showing the newest {impact.data.transactions.length} of {impact.data.total}.
            </p>
          )}
        </div>
      )}
    </div>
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
  const unreachable = phase === 'unreachable';
  const retry = unreachable || phase === 'failed';
  const label = `Update ${count} ${count === 1 ? 'transaction' : 'transactions'}`;
  return (
    <CommitButton
      action={unreachable ? 'check' : 'save'}
      busy={phase === 'saving' || phase === 'checking'}
      busyLabel={phase === 'checking' ? 'Checking…' : 'Saving…'}
      status={
        phase === 'checking' ? 'Lost the connection. Checking whether the change was saved…' : null
      }
      failure={correctionFailure(phase)}
      onClick={unreachable ? onCheck : onUpdate}
    >
      {unreachable && "Couldn't confirm · Check again"}
      {phase === 'failed' && "Couldn't save · Try again"}
      {!retry && label}
    </CommitButton>
  );
}

type Move = {amount: number; from: string | null; to: string | null};

const counted = (
  row: Pick<BankTransaction, 'leftOutOfTotals' | 'bankAccountHidden' | 'amountInBaseCurrency'>,
) => !row.leftOutOfTotals && !row.bankAccountHidden && row.amountInBaseCurrency !== null;

function spendingKey(amount: number, category: string | null) {
  if (amount >= 0 && category !== 'REFUND') return null;
  return presentCategory(category);
}

const move = (amount: number, current: string | null, target: BankTransactionCategory): Move => ({
  amount: -amount,
  from: spendingKey(amount, current),
  to: spendingKey(amount, target),
});

function EffectPreview({
  transaction,
  category,
  others,
}: {
  transaction: BankTransaction;
  category: BankTransactionCategory;
  others: BankTransactionCategoryImpact['transactions'];
}) {
  const {breakdown, failed, refetch, name, from, covers} = useMonthSpending(transaction);
  const online = useIsOnline();
  const currency = breakdown?.baseCurrency;
  const own = transaction.cashFlowTreatment === 'INTERNAL' ? [] : [transaction];
  const moves = [...own, ...others]
    .filter((row) => counted(row) && covers(row.date))
    .map((row) => move(Number(row.amountInBaseCurrency), row.category, category))
    .filter((row) => row.from !== row.to);
  if (moves.length === 0) return null;

  const period = breakdown?.periods.find((candidate) => candidate.start === from);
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
    <div className='grid grid-cols-[minmax(0,1fr)] border-t border-rule pt-4'>
      <section
        aria-labelledby='effect-heading'
        aria-hidden={!currency || undefined}
        className={cn('col-start-1 row-start-1 flex flex-col gap-2.5', failed && 'invisible')}
      >
        <h3 id='effect-heading' className='font-text text-effect-heading text-ink-quiet'>
          {name} · All visible accounts
        </h3>
        {keys.map((key) => {
          const was = before.get(key) ?? 0;
          const will = after.get(key) ?? 0;
          const shown = key === UNCATEGORIZED ? 'NEEDS_REVIEW' : (key as BankTransactionCategory);
          const {tone} = categoryMark(shown);
          return (
            <div key={key} data-testid={`effect-${key}`} className='flex items-center gap-3'>
              <CategoryChoiceMark category={shown} size='effect' />
              <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
                <span className='flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5'>
                  <span className='text-effect-name wrap-anywhere'>
                    {formatBankTransactionCategory(shown)}
                  </span>
                  {currency ? (
                    <span className='ml-auto flex shrink-0 items-center gap-1.5 tabular-nums'>
                      <span className='text-effect-before text-ink-quiet'>
                        {formatCurrency(was, currency)}
                      </span>
                      <ArrowRight aria-hidden className='size-3.5 icon-stroke text-ink-quiet' />
                      <span className='sr-only'> becomes </span>
                      <span className='text-effect-after text-ink'>
                        {formatCurrency(will, currency)}
                      </span>
                    </span>
                  ) : (
                    <LineBone className='h-3 w-28' />
                  )}
                </span>
                <span
                  aria-hidden
                  className='h-impact-track overflow-hidden rounded-full bg-surface'
                >
                  <span
                    className='block h-full rounded-full'
                    style={{
                      width: `${currency && largest > 0 ? (Math.max(0, will) / largest) * 100 : 0}%`,
                      backgroundColor: tone ?? 'var(--color-ink-quiet)',
                    }}
                  />
                </span>
              </span>
            </div>
          );
        })}
      </section>
      {failed && (
        <p className='col-start-1 row-start-1 flex flex-wrap content-start items-center gap-x-3 text-detail text-ink-quiet'>
          {online ? (
            <>
              {"Couldn't load this month's spending, so its effect isn't shown."}
              <Button variant='text' onClick={() => void refetch()}>
                Try again
              </Button>
            </>
          ) : (
            "You're offline, so the effect on this month's spending isn't shown."
          )}
        </p>
      )}
    </div>
  );
}
