import {type NavigateOptions, linkOptions} from '@tanstack/react-router';
import {
  type ScopedMerchantRanking,
  type ScopedPeriodSpending,
  type ScopedTagSpending,
  isBankTransactionCategory,
} from '@wisp/contracts';
import {type MouseEvent, type ReactNode, useEffect} from 'react';

import {Figure, FigureRoom} from '@/components/core/figure';
import {FittingText} from '@/components/core/fitting-text';
import {LoadedListEnd} from '@/components/core/list-end';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {CategoryMark, MerchantMark} from '@/features/banking/components/merchant-mark';
import {TagMark} from '@/features/banking/components/tag-mark';
import type {Against} from '@/features/banking/utils/against';
import {categoryLabel} from '@/features/banking/utils/bank-transaction-category-meta';
import {categoryDrill, flowDrill} from '@/features/banking/utils/drill-links';
import {chosenAccounts} from '@/features/banking/utils/spending-days';
import {type GrownRows, keptGrownList} from '@/hooks/use-grown-list';
import {useLeavePage, useOpenerLinks} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {cn} from '@/utils/cn';
import {longestOf} from '@/utils/figure-text';
import {formatMoney, toCents} from '@/utils/money';
import {opensNewTab} from '@/utils/opens-new-tab';

import type {TrendsSearch} from '../types/trends-search';
import {rememberTrendsRows} from '../utils/remembered-rows';
import {type ShownPeriod, calendarPeriodOf} from '../utils/shown-period';
import {type SpendingChange, rowChange} from '../utils/spending-changes';
import {isShare, shareLabel, sharedTotal} from '../utils/spending-shares';

const PART = 'breakdown';

declare module '@tanstack/react-router' {
  interface HistoryState {
    merchantOpened?: boolean;
  }
}

type Row = {
  key: string;
  label: string;
  cents: number;
  mark: ReactNode;
  share: number | null;
  change: SpendingChange | null;
  link: Pick<NavigateOptions, 'to' | 'params' | 'search'>;
  isOpen?: boolean;
  onOpen?: () => void;
};

export function BreakdownText({children}: {children: ReactNode}) {
  return (
    <p className='py-3 font-text text-detail text-pretty text-ink-quiet tabular-nums'>{children}</p>
  );
}

const NothingSpent = () => <BreakdownText>No spending in this period.</BreakdownText>;

const money = (cents: number, currency: string | null) => formatMoney(cents / 100, currency);

function drawChange(
  {cents, isNew}: SpendingChange,
  currency: string | null,
  comparedWith: string,
): {secondValue?: string; wholeSecondValue?: ReactNode} {
  if (isNew) return {secondValue: 'New'};
  const more = cents > 0;
  const difference = `${money(Math.abs(cents), currency)} ${more ? 'more' : 'less'}`;
  return {
    wholeSecondValue: (
      <span className={cn('block', more ? 'text-negative' : 'text-positive')}>
        <FittingText
          keepsLast
          texts={[{text: `${difference} than ${comparedWith}`}, {text: difference}]}
        />
      </span>
    ),
  };
}

function Rows({
  rows,
  currency,
  comparedWith,
  end,
}: {
  rows: Row[];
  comparedWith: string;
  currency: string | null;
  end?: ReactNode;
}) {
  const linkFrom = useOpenerLinks(PART);
  const longest = longestOf(rows.map(({cents}) => ({text: money(cents, currency)})));
  const press = (row: Row, leave: (event: MouseEvent) => void) => (event: MouseEvent) => {
    if (!row.onOpen) return leave(event);
    if (opensNewTab(event)) return;
    event.preventDefault();
    row.onOpen();
  };
  return (
    <>
      <FigureRoom as='column' longest={longest}>
        <RowList>
          {rows.map((row) => (
            <li key={row.key} className='@container/rows min-h-row'>
              <RowLink
                look='list'
                {...row.link}
                data-report-opener={row.key}
                onClick={press(row, linkFrom(row.key, row.link).onClick)}
                selected={row.isOpen}
                leading={row.mark}
                title={<bdi className='block truncate clip-room'>{row.label}</bdi>}
                keepsDetail
                detail={row.share === null ? undefined : shareLabel(row.share)}
                value={
                  <Figure size='amount' longest={{text: money(row.cents, currency)}}>
                    {money(row.cents, currency)}
                  </Figure>
                }
                {...(row.change && drawChange(row.change, currency, comparedWith))}
              />
            </li>
          ))}
        </RowList>
      </FigureRoom>
      {end}
    </>
  );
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
}: RowsOf<ScopedPeriodSpending>) {
  const {categories, baseCurrency, start, end, through} = spending;
  const count = categories.length;
  useEffect(() => {
    if (count > 0) rememberTrendsRows({categories: count});
  }, [count]);
  if (count === 0) return <NothingSpent />;
  const total = sharedTotal(categories.map((row) => toCents(row.spending)));
  const calendar = accounts ? null : calendarPeriodOf(period);
  const linkOf = (category: string) =>
    calendar === null
      ? linkOptions({
          to: '/transactions',
          search: {
            ...categoryDrill(category, start, through ?? end),
            ...chosenAccounts(spending, accounts),
          },
        })
      : linkOptions({
          to: '/trends/categories/$category',
          params: {category},
          search: {
            period: calendar,
            compare: against.value === 'usual' ? undefined : against.value,
          },
        });
  return (
    <Rows
      currency={baseCurrency}
      comparedWith={against.name}
      rows={categories.map((row) => {
        const category = isBankTransactionCategory(row.category) ? row.category : null;
        const cents = toCents(row.spending);
        const share = cents / total;
        return {
          key: row.category,
          label: categoryLabel(row.category),
          cents,
          mark: <CategoryMark size='row' transaction={{category, cashFlowTreatment: 'EXPENSE'}} />,
          share: isShare(share) ? share : null,
          change: rowChange(row, spending, against.value),
          link: linkOf(row.category),
        };
      })}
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
    <Rows
      currency={baseCurrency}
      comparedWith={against.name}
      end={<LoadedListEnd shown={grown.count} total={merchants.length} onMore={grown.showMore} />}
      rows={merchants.slice(0, grown.count).map((merchant) => {
        const cents = toCents(merchant.spending);
        const share = cents / toCents(total);
        const link = linkOptions({to: '/trends', search: {...search, merchant: merchant.id}});
        return {
          key: merchant.id,
          label: merchant.name,
          cents,
          mark: <MerchantMark merchant={merchant} />,
          share: isShare(share) ? share : null,
          change: spending ? rowChange(merchant, spending, against.value) : null,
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
      })}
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
    return <BreakdownText>No tagged spending in this period.</BreakdownText>;
  const total = sharedTotal((spending?.categories ?? []).map((row) => toCents(row.spending)));
  const shareOf = (cents: number) => (isShare(cents / total) ? cents / total : null);
  const share = shareOf(toCents(tagged));
  return (
    <>
      <BreakdownText>
        {money(toCents(tagged), baseCurrency)} tagged
        {share !== null && ` · ${shareLabel(share)} of your spending`}
      </BreakdownText>
      <Rows
        currency={baseCurrency}
        comparedWith={against.name}
        end={<LoadedListEnd shown={grown.count} total={count} onMore={grown.showMore} />}
        rows={tags.slice(0, grown.count).map((tag) => {
          const cents = toCents(tag.spending);
          return {
            key: tag.id,
            label: tag.name,
            cents,
            mark: <TagMark color={tag.color} size='row' />,
            share: shareOf(cents),
            change: spending ? rowChange(tag, spending, against.value) : null,
            link: linkOptions({
              to: '/transactions',
              search: {
                ...flowDrill('SPENDING', start, through ?? end),
                ...chosenAccounts(byTag, accounts),
                tagIds: [tag.id],
              },
            }),
          };
        })}
      />
    </>
  );
}
