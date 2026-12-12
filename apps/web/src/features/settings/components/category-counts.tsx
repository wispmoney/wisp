import {BANK_TRANSACTION_UNCATEGORIZED} from '@wisp/contracts';

import {LoadErrorState} from '@/components/shared/state-message';
import {
  CATEGORY_GROUP_LABEL,
  PICKABLE_CATEGORIES,
  groupCategories,
} from '@/features/banking/utils/bank-transaction-category-meta';
import {useGetBankTransactionBreakdown} from '@/features/dashboard/api/use-get-bank-transaction-breakdown';
import {CategoryName} from '@/features/dashboard/components/category-name';
import {TextBone} from '@/features/dashboard/components/loading';
import {historyFrom} from '@/features/dashboard/utils/overview';
import {useLocalDate} from '@/hooks/use-local-date';
import {cn} from '@/utils/cn';

function useCategoryCounts() {
  const today = useLocalDate();
  const {breakdown, isError, error, refetch} = useGetBankTransactionBreakdown(
    'year',
    'allCategories',
    historyFrom(today),
    today,
    today,
  );
  const counts = new Map<string, number>();
  for (const period of breakdown?.periods ?? [])
    for (const part of period.parts) counts.set(part.key, (counts.get(part.key) ?? 0) + part.count);
  return {counts: breakdown ? counts : null, isError: isError && !breakdown, error, refetch};
}

/** The counts, under a heading the caller pins with the AI switch (`headingId`). */
export function CategoryCounts({headingId}: {headingId: string}) {
  const {counts, isError, error, refetch} = useCategoryCounts();
  const groups: {label: string | null; keys: string[]}[] = groupCategories(PICKABLE_CATEGORIES).map(
    (group) => ({label: group.label, keys: group.categories}),
  );
  if (counts?.get(BANK_TRANSACTION_UNCATEGORIZED))
    groups.push({label: 'Other', keys: [BANK_TRANSACTION_UNCATEGORIZED]});

  return (
    <section
      aria-labelledby={headingId}
      // Nothing in the list takes focus, so the list does: a keyboard can then scroll it in every browser.
      tabIndex={0}
      className='-mt-2 min-w-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
    >
      {isError ? (
        <LoadErrorState
          size='section'
          title="Couldn't load the category counts"
          error={error}
          onRetry={refetch}
        />
      ) : (
        <div aria-busy={counts ? undefined : true}>
          {groups.map((group) => (
            <div key={group.label ?? 'categories'}>
              {group.label && (
                <p
                  aria-hidden='true'
                  className={cn(
                    CATEGORY_GROUP_LABEL,
                    'sticky -top-px z-4 mt-3.5 bg-card py-1.5 [@media(max-height:30rem)]:static',
                  )}
                >
                  {group.label}
                </p>
              )}
              <ul aria-label={group.label ?? 'Categories'}>
                {group.keys.map((key) => (
                  <li
                    key={key}
                    className='flex min-h-11 items-center justify-between gap-4 border-b border-border/60 py-2'
                  >
                    <CategoryName category={key} className='text-body' />
                    {counts ? (
                      <span
                        className={
                          counts.get(key)
                            ? 'numeric text-body'
                            : 'numeric text-body text-muted-foreground'
                        }
                      >
                        {(counts.get(key) ?? 0).toLocaleString()}
                      </span>
                    ) : (
                      <span className='text-body'>
                        <TextBone className='w-[2em]' />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
