import {linkOptions} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {useEffect, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {useHasMissingBaseAmounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {TagDot} from '@/features/banking/components/tag-pill';
import {flowDrill} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';

import {useTagSpending} from '../api/use-tag-spending';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {rowChange} from '../utils/spending-changes';
import type {SpendingPeriod} from '../utils/spending-period';
import {SpendingList, SpendingListLoading, SpendingListRow} from './spending-rows';

/** Without shares: a transaction can carry several tags, so the tags don't add up to the period. */
export function TagSpending({
  spending,
  waiting,
  period,
  comparison,
  today,
}: {
  /** What the rows compare with; they show without a change while it is missing. */
  spending: PeriodSpending | undefined;
  /** Whether `spending` is still on its way. */
  waiting: boolean;
  period: SpendingPeriod;
  comparison: SpendingComparison;
  today: string;
}) {
  const [remembered] = useState(() => insightsRows().tagRows);
  const missingBaseAmounts = useHasMissingBaseAmounts();
  const byTag = useTagSpending(period.interval, period.start, today);
  const count = byTag.spending?.tags.length ?? 0;
  useEffect(() => {
    if (count > 0) rememberInsightsRows({tagRows: count});
  }, [count]);
  if (byTag.isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your tags"
        error={byTag.error}
        onRetry={byTag.refetch}
      />
    );
  if (!byTag.spending || (count === 0 && waiting))
    return <SpendingListLoading count={remembered} label='Loading spending by tag' />;
  const {tags, start, end, through, baseCurrency} = byTag.spending;
  if (count === 0)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>
        No tagged spending in this period.
      </p>
    );
  return (
    <SpendingList>
      {tags.map((tag) => (
        <SpendingListRow
          key={tag.id}
          row={{
            key: tag.id,
            label: tag.name,
            cents: toCents(tag.spending),
            icon: (
              <span className='grid size-9 place-items-center'>
                <TagDot color={tag.color} />
              </span>
            ),
            change: spending ? rowChange(tag, spending, comparison) : null,
            link: linkOptions({
              to: '/transactions',
              search: {
                ...flowDrill('SPENDING', start, through ?? end, missingBaseAmounts),
                tagIds: [tag.id],
              },
            }),
          }}
          currency={baseCurrency}
        />
      ))}
    </SpendingList>
  );
}
