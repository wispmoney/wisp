import {linkOptions} from '@tanstack/react-router';
import {
  type ScopedMerchantRanking,
  type ScopedPeriodSpending,
  type ScopedTagSpending,
} from '@wisp/contracts';
import {type ReactNode, useEffect} from 'react';

import {TextLink} from '@/components/core/button';
import {EmptyText} from '@/components/core/empty-text';
import {FittingText} from '@/components/core/fitting-text';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {SpendingCategoryMark} from '@/features/banking/components/spending-row';
import {TagLabel} from '@/features/banking/components/tag-label';
import type {Against} from '@/features/banking/utils/against';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {categoryLink} from '@/features/banking/utils/category-link';
import {flowDrill} from '@/features/banking/utils/drill-links';
import type {ShownPeriod} from '@/features/banking/utils/shown-period';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {type GrownRows, keptGrownList} from '@/hooks/use-grown-list';
import {useLeavePage} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {withoutIbans} from '@/utils/account-numbers';
import {cn} from '@/utils/cn';
import {unlessHidden} from '@/utils/hidden-amounts';
import {formatMoney, toCents} from '@/utils/money';

import type {TrendsSearch} from '../types/trends-search';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {type SpendingChange, rowChange} from '../utils/spending-changes';
import {shareText, sharedTotal} from '../utils/spending-shares';
import {BreakdownText, PART, ReportRows} from './report-rows';

declare module '@tanstack/react-router' {
  interface HistoryState {
    merchantOpened?: boolean;
  }
}

const NothingSpent = () => <EmptyText title='No spending in this period' />;

const money = (cents: number, currency: string | null) => formatMoney(cents / 100, currency);

function drawChange(
  change: SpendingChange | null,
  currency: string | null,
  comparedWith: string,
): {secondValue?: string; wholeSecondValue?: ReactNode} {
  if (!change) return {};
  const {cents, isNew} = change;
  if (isNew) return {secondValue: 'New'};
  const more = cents > 0;
  const difference = `${money(Math.abs(cents), currency)} ${more ? 'more' : 'less'}`;
  const compared = {text: `${difference} than ${comparedWith}`};
  const without = {text: `${more ? 'More' : 'Less'} than ${comparedWith}`};
  return {
    wholeSecondValue: (
      <span className={cn('block', more ? 'text-negative' : 'text-positive')}>
        <FittingText
          keepsLast
          texts={unlessHidden(
            [compared, {text: difference}],
            [without, {text: `${more ? 'More' : 'Less'} than before`}],
          )}
        />
      </span>
    ),
  };
}

type RowsOf<Answer> = {
  answer: Answer;
  period: ShownPeriod;
  accounts: string[] | undefined;
  against: Against;
};

export function CategoryRows({
  answer: spending,
  period,
  accounts,
  against,
  compare,
}: RowsOf<ScopedPeriodSpending> & Pick<TrendsSearch, 'compare'>) {
  const {categories, baseCurrency} = spending;
  const count = categories.length;
  useEffect(() => {
    if (count > 0) rememberTrendsRows({categories: count});
  }, [count]);
  if (count === 0) return <NothingSpent />;
  const total = sharedTotal(categories.map((row) => toCents(row.spending)));
  return (
    <ReportRows
      items={categories}
      rowOf={(row) => {
        const cents = toCents(row.spending);
        return {
          key: row.category,
          label: categoryLabel(row.category),
          amount: money(cents, baseCurrency),
          mark: <SpendingCategoryMark category={row.category} />,
          share: shareText(cents / total),
          ...drawChange(rowChange(row, spending, against.value), baseCurrency, against.name),
          link: categoryLink(row.category, {period: period.query, accounts, compare}),
        };
      }}
    />
  );
}

type WithTotal = {spending: ScopedPeriodSpending | undefined; grown: GrownRows};

export function MerchantRows({
  answer: {merchants, spending: total, baseCurrency, total: count},
  spending,
  period,
  against,
  search,
  grown,
}: Omit<RowsOf<ScopedMerchantRanking>, 'accounts'> & WithTotal & {search: TrendsSearch}) {
  const leave = useLeavePage();
  const shown = useShownEntry();
  useEffect(() => {
    if (count > 0) rememberTrendsRows({merchants: count});
  }, [count]);
  if (total === null) return <BreakdownText>No data for {period.name} yet.</BreakdownText>;
  if (count === 0) return <NothingSpent />;
  return (
    <ReportRows
      items={merchants}
      grown={grown}
      rowOf={(merchant) => {
        const cents = toCents(merchant.spending);
        const link = linkOptions({to: '/trends', search: {...search, merchant: merchant.id}});
        return {
          key: merchant.id,
          label: withoutIbans(merchant.name),
          amount: money(cents, baseCurrency),
          mark: <MerchantMark merchant={merchant} />,
          share: shareText(cents / toCents(total)),
          ...(spending &&
            drawChange(rowChange(merchant, spending, against.value), baseCurrency, against.name)),
          link,
          isOpen: search.merchant === merchant.id,
          onOpen: () =>
            leave(
              {part: PART, name: merchant.id},
              {
                ...link,
                state: {...keptGrownList(shown), merchantOpened: true},
                resetScroll: false,
              },
            ),
        };
      }}
    />
  );
}

export function TagRows({
  answer: byTag,
  spending,
  period,
  accounts,
  against,
  grown,
}: RowsOf<ScopedTagSpending> & WithTotal) {
  const {tags, tagged, start, end, through, baseCurrency} = byTag;
  const count = tags.length;
  useEffect(() => {
    if (count > 0) rememberTrendsRows({tagRows: count});
  }, [count]);
  if (tagged === null) return <BreakdownText>No data for {period.name} yet.</BreakdownText>;
  if (count === 0 && toCents(tagged) === 0)
    return (
      <EmptyText
        title='No tagged spending in this period'
        detail='Open a transaction to tag it, or select several at once.'
        step={
          <TextLink
            to='/transactions'
            search={{
              ...flowDrill('SPENDING', start, through ?? end),
              ...chosenAccounts(byTag, accounts),
            }}
          >
            Show transactions
          </TextLink>
        }
      />
    );
  const total = sharedTotal((spending?.categories ?? []).map((row) => toCents(row.spending)));
  const share = shareText(toCents(tagged) / total);
  const line = unlessHidden(
    `${money(toCents(tagged), baseCurrency)} tagged${share ? ` · ${share} of your spending` : ''}`,
    share && `${share} of your spending is tagged`,
  );
  return (
    <>
      {line && <BreakdownText>{line}</BreakdownText>}
      <ReportRows
        items={tags}
        grown={grown}
        rowOf={(tag) => {
          const cents = toCents(tag.spending);
          return {
            key: tag.id,
            label: <TagLabel tag={tag} />,
            amount: money(cents, baseCurrency),
            share: shareText(cents / total),
            ...(spending &&
              drawChange(rowChange(tag, spending, against.value), baseCurrency, against.name)),
            link: linkOptions({
              to: '/transactions',
              search: {
                ...flowDrill('SPENDING', start, through ?? end),
                ...chosenAccounts(byTag, accounts),
                tagIds: [tag.id],
              },
            }),
          };
        }}
      />
    </>
  );
}
