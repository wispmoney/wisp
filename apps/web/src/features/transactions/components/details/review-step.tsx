import type {UseQueryResult} from '@tanstack/react-query';
import type {
  BankTransaction,
  BankTransactionCategory,
  BankTransactionCategoryImpact,
} from '@wisp/contracts';
import {Fragment} from 'react';

import {Checkbox} from '@/components/core/checkbox';
import {FailedLoad} from '@/components/core/failed-load';
import {RowBones} from '@/components/core/row-bones';
import {CommitButton} from '@/components/shared/commit-button';
import type {CorrectionPhase} from '@/features/banking/api/use-category-correction';
import {
  formatBankTransactionCategory,
  formatBankTransactionDate,
  resolveBankTransactionDisplayTitle,
} from '@/features/banking/utils/formatters';
import {useIsOnline} from '@/hooks/use-connection';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';
import {signedAmount} from '@/utils/format-currency';
import {groupBy} from '@/utils/group-by';

import {correctionFailure} from '../../utils/details';
import {shortDate, transactionCount} from '../../utils/lines';
import {ChosenCategory} from './category-step';
import {EffectPreview, EffectUnderTick} from './effect-preview';
import {UNCATEGORIZED, presentCategory, useCategoryEffect} from './use-category-effect';

type Impact = UseQueryResult<BankTransactionCategoryImpact, Error>;

type ImpactRow = BankTransactionCategoryImpact['transactions'][number];

function groupLabel(category: string, count: number, isCut: boolean) {
  const those = isCut ? `The ${formatCount(count)} shown` : `All ${formatCount(count)}`;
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
  const effect = useCategoryEffect({
    transaction,
    category,
    similar: impact.data?.action === 'APPLY' ? rows : [],
    ticked,
  });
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
      <EffectPreview effect={effect} />
      {impact.isPending && !impact.isPaused && !failure && <RowBones count={2} />}
      {failure && online && (
        <FailedLoad titleAs='h3' title="Couldn't find similar transactions" failure={failure} />
      )}
      {rows.length > 0 && (
        <div role='group' aria-labelledby='similar-heading' className='flex flex-col'>
          <h3 id='similar-heading' className='font-text text-group text-ink-quiet'>
            {countLabel(rows.length, 'similar transaction')}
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
                  <EffectUnderTick effect={effect} category={from} />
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
                  {group.length === 1 && <EffectUnderTick effect={effect} category={from} />}
                </Checkbox>
              ))}
            </Fragment>
          ))}
          {impact.data && isCut && (
            <p className='mt-2 text-detail text-ink-quiet'>
              Showing the newest {formatCount(impact.data.transactions.length)} of{' '}
              {formatCount(impact.data.total)}.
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
  const label = `Update ${transactionCount(count)}`;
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
