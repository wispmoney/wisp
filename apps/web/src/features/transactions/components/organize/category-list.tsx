import {useQuery} from '@tanstack/react-query';
import {
  BANK_TRANSACTION_UNCATEGORIZED,
  type BankTransactionCategoryFilterValue,
} from '@wisp/contracts';
import {useId, useRef} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {breakdownQueryOptions} from '@/features/banking/api/use-get-bank-transaction-breakdown';
import {SpendingCategoryMark} from '@/features/banking/components/spending-row';
import {
  PICKABLE_CATEGORIES,
  categoryLabel,
  groupCategories,
} from '@/features/banking/utils/bank-transaction-category-meta';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {historyFrom} from '@/utils/history';

import {CountRow} from './count-row';
import {ListHead} from './list-head';
import {SCOPE} from './scope';
import {useReturnToRow} from './use-return-to-row';

type Group = {label: string | null; categories: BankTransactionCategoryFilterValue[]};

const GROUPS: Group[] = groupCategories(PICKABLE_CATEGORIES);
const UNCATEGORIZED: Group = {label: 'Other', categories: [BANK_TRANSACTION_UNCATEGORIZED]};

function useCategoryCounts() {
  const lastDay = `${Number(useLocalDate().slice(0, 4)) + 1}-12-31`;
  const breakdown = useQuery(
    breakdownQueryOptions('year', 'allCategories', historyFrom(lastDay), lastDay, lastDay),
  );
  const failure = useHeldFailure(breakdown);
  if (!breakdown.data) return {counts: null, failure};
  const counts = new Map<string, number>();
  for (const {parts} of breakdown.data.periods)
    for (const {key, count} of parts) counts.set(key, (counts.get(key) ?? 0) + count);
  return {counts, failure: undefined};
}

function CategoryGroup({
  group: {label, categories},
  countOf,
}: {
  group: Group;
  countOf: (category: string) => number | 'loading' | 'unknown';
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={label ? headingId : undefined}
      aria-label={label ? undefined : 'Spending'}
    >
      {label && (
        <h3 id={headingId} className='pt-4 pb-1 font-text text-group text-ink-quiet'>
          {label}
        </h3>
      )}
      <ul>
        {categories.map((category) => (
          <li key={category}>
            <CountRow
              mark={<SpendingCategoryMark category={category} />}
              name={categoryLabel(category)}
              count={countOf(category)}
              opens={category}
              filter={{categories: [category]}}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CategoryList() {
  const {counts, failure} = useCategoryCounts();
  const list = useRef<HTMLDivElement>(null);
  useReturnToRow(list, counts !== null);
  const countOf = (category: string) => {
    if (counts) return counts.get(category) ?? 0;
    return failure ? 'unknown' : 'loading';
  };
  const groups = counts?.get(BANK_TRANSACTION_UNCATEGORIZED) ? [...GROUPS, UNCATEGORIZED] : GROUPS;
  return (
    <div ref={list}>
      <ListHead>
        {failure ? (
          <FailedLoad
            size='line'
            isInRow
            title="Couldn't count the transactions"
            failure={failure}
          />
        ) : (
          SCOPE
        )}
      </ListHead>
      {!counts && !failure && (
        <span role='status' className='sr-only'>
          Counting transactions
        </span>
      )}
      {groups.map((group) => (
        <CategoryGroup key={group.label ?? 'spending'} group={group} countOf={countOf} />
      ))}
    </div>
  );
}
