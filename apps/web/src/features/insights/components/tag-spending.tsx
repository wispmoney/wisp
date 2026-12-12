import {linkOptions} from '@tanstack/react-router';
import type {PeriodSpending, SpendingComparison} from '@wisp/contracts';
import {Tag as TagIcon} from 'lucide-react';
import {useEffect, useState} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {useHasMissingBaseAmounts} from '@/features/banking/api/use-get-bank-transaction-review-counts';
import {TAG_COLOR_META} from '@/features/banking/utils/tag-color-meta';
import {flowDrill} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';
import {cn} from '@/utils/cn';

import {useTagSpending} from '../api/use-tag-spending';
import {insightsRows, rememberInsightsRows} from '../utils/remembered-rows';
import {rowChange} from '../utils/spending-changes';
import type {SpendingPeriod} from '../utils/spending-period';
import {isShare, sharedTotal, tagArcColor} from '../utils/spending-slices';
import {TOP_ROWS, useShowAll} from '../utils/use-show-all';
import {ShowAll} from './show-all';
import {SpendingList, SpendingListRow} from './spending-rows';
import {ShareLayout, SpendingSharesLoading} from './spending-shares';
import {TagRing} from './tag-ring';

/** Every share is of the whole period: a transaction can carry several tags, so the tags don't add up to one. */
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
  const {all, showAll, listRef} = useShowAll();
  const [active, setActive] = useState<string | null>(null);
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
  // The ring and every share need the period's whole spending, so the tags wait for it.
  if (!byTag.spending || waiting)
    return (
      <SpendingSharesLoading count={remembered} things='tags' label='Loading spending by tag' />
    );
  const {tags, tagged, start, end, through, baseCurrency} = byTag.spending;
  if (count === 0 && toCents(tagged) === 0)
    return (
      <p className='pt-3 text-body-small text-muted-foreground'>
        No tagged spending in this period.
      </p>
    );
  const total = sharedTotal((spending?.categories ?? []).map((row) => toCents(row.spending)));
  const rows = all ? tags : tags.slice(0, TOP_ROWS);
  // The API leaves out a tag whose spending nets to zero, so a lone tag can be less than all that is tagged.
  const alone = count === 1 && tags[0].spending === tagged;
  const pointed = alone ? tags[0] : tags.find(({id}) => id === active);
  const tagShare = pointed && {
    label: pointed.name,
    cents: toCents(pointed.spending),
    color: tagArcColor(TAG_COLOR_META[pointed.color].color),
  };
  const shown = tagShare ?? {label: 'Tagged', cents: toCents(tagged)};
  return (
    <div ref={listRef}>
      <ShareLayout
        donut={total > 0 && <TagRing shown={shown} total={total} currency={baseCurrency} />}
      >
        {count > 0 && (
          <SpendingList>
            {rows.map((tag) => (
              <SpendingListRow
                key={tag.id}
                row={{
                  key: tag.id,
                  label: tag.name,
                  cents: toCents(tag.spending),
                  icon: (
                    <span
                      aria-hidden='true'
                      className={cn(
                        'grid size-9 shrink-0 place-items-center rounded-full border border-(--tag)/30 bg-(--tag)/10 text-(--tag)',
                        TAG_COLOR_META[tag.color].className,
                      )}
                    >
                      <TagIcon className='size-4' />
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
                share={
                  isShare(toCents(tag.spending) / total) ? toCents(tag.spending) / total : undefined
                }
                wrap
                active={active === tag.id}
                onActive={(on) => setActive(on ? tag.id : null)}
              />
            ))}
          </SpendingList>
        )}
      </ShareLayout>
      {!all && <ShowAll count={count} things='tags' onShow={showAll} />}
    </div>
  );
}
