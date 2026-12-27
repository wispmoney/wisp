import type {
  BankTransactionCategoryFilterValue,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import type {BarsLook, PeriodBar} from '@/components/charts/period-bar';
import {PeriodBars} from '@/components/charts/period-bars';
import {TextLink} from '@/components/core/button';
import {MoneyWords} from '@/components/core/figure';
import {WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {missingDaysNotes} from '@/features/banking/utils/scope-notes';
import {type Calendar, periodSearch} from '@/features/banking/utils/shown-period';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {type PageLink, useOpenerLinks} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {dayLabel} from '@/utils/day-labels';
import {centsMoney} from '@/utils/money';

import {useUncountedInCategory} from '../api/use-category-transactions';
import type {CategorySearch} from '../types/trends-search';
import {type CategoryBar, type CategoryFigures, mayHaveBars} from '../utils/category-figures';
import type {CategoryPeriod} from '../utils/category-periods';
import {PART} from './report-frame';

const LINE = 'flex min-h-link items-center font-text text-delta text-ink-quiet tabular-nums';
const SERIES: BarsLook['series'] = [{label: 'Spent', tone: 'out'}];
const AVERAGE = 'Average month';
const BAR_BONES = 12;

function Head({
  label,
  aside,
  total,
  children,
}: {
  label: ReactNode;
  aside?: ReactNode;
  total: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className='flex flex-wrap items-center justify-between gap-x-4'>
        <p className={LINE}>{label}</p>
        {aside}
      </div>
      <p className='@container min-h-total content-center'>{total}</p>
      <p className={LINE}>{children}</p>
    </>
  );
}

export function LoadingCategorySpending({
  period,
  isRoomKnown = true,
}: {
  period: CategoryPeriod;
  isRoomKnown?: boolean;
}) {
  return (
    <div aria-busy>
      <Head label={isRoomKnown ? 'Spent' : <WordBone className='w-24' />} total={<TotalBone />}>
        {mayHaveBars(period) && <WordBone className='w-44' />}
      </Head>
      {mayHaveBars(period) && (
        <LoadingBars
          count={BAR_BONES}
          series={SERIES}
          usual={{label: AVERAGE, cents: null}}
          currency={null}
          linkLabel='Open in Trends'
          by='month'
        />
      )}
    </div>
  );
}

export function CategorySpending({
  category,
  search,
  figures: {total, average, by, bars, isPartUncounted},
  months,
  calendar: {today},
  period,
  names,
  drill,
}: {
  category: BankTransactionCategoryFilterValue;
  search: CategorySearch;
  figures: CategoryFigures;
  months: ScopedBankTransactionBreakdown;
  calendar: Calendar;
  period: CategoryPeriod;
  names: (id: string) => string;
  drill: TransactionsSearch;
}) {
  const linkFrom = useOpenerLinks(PART);
  const {opener} = useShownEntry();
  const [picked, setPicked] = useState<number | null>(() => {
    const left = bars.findIndex(({key}) => opener?.part === PART && opener.name === key);
    return left < 0 ? null : left;
  });
  const {baseCurrency, scope} = months;
  const currency = baseCurrency ?? 'EUR';
  const uncounted = useUncountedInCategory(drill, isPartUncounted) ?? 0;
  const isPart = period.end >= today || scope.through! < period.end;
  const {accounts, compare} = search;
  const linkOf = ({period: {query}}: CategoryBar): PageLink => {
    const kept = {...periodSearch(query), accounts, compare};
    if (by === 'month') return {to: '/trends', search: kept};
    return {to: '/trends/categories/$category', params: {category}, search: kept};
  };
  const drawn = bars.map(({key, tick, name, state, cents, period}): PeriodBar =>
    state === 'no-data'
      ? {key, tick, name, state}
      : {
          key,
          tick,
          name,
          state,
          values: [cents],
          link: linkFrom(key, linkOf({key, tick, name, state, cents, period})),
        },
  );
  const last = bars[bars.length - 1];
  const missingDays = missingDaysNotes(scope.missingDays, names);
  return (
    <>
      <Head
        label={isPart ? `Spent so far, to ${dayLabel(scope.through!)}` : 'Spent'}
        aside={
          uncounted > 0 && (
            <TextLink
              look='quiet'
              {...linkFrom('missing', {
                to: '/transactions',
                search: {...drill, baseAmount: 'MISSING'},
              })}
            >
              {uncounted === 1
                ? '1 transaction not counted yet'
                : `${uncounted.toLocaleString()} transactions not counted yet`}
            </TextLink>
          )
        }
        total={<Total amount={total / 100} currency={currency} />}
      >
        {average !== null && (
          <span>
            {AVERAGE}{' '}
            <span className='font-semibold text-ink'>
              <MoneyWords size='delta'>{centsMoney(average, currency)}</MoneyWords>
            </span>
          </span>
        )}
      </Head>
      {missingDays && (
        <p className='pb-2 font-text text-detail text-pretty text-ink-quiet'>{missingDays}</p>
      )}
      {last && (
        <PeriodBars
          label={`Spent per ${by}, ${bars[0].name} to ${last.name}`}
          bars={drawn}
          series={SERIES}
          usual={by === 'month' && average !== null ? {label: AVERAGE, cents: average} : undefined}
          currency={currency}
          linkLabel={by === 'month' ? 'Open in Trends' : 'Open year'}
          by={by}
          at={picked ?? bars.length - 1}
          isPicked={picked !== null}
          onPick={setPicked}
        />
      )}
    </>
  );
}
