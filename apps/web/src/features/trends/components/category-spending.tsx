import type {
  BankTransactionCategoryFilterValue,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {LoadingBars} from '@/components/charts/bars-frame';
import type {BarSeries, LinkLabel, PeriodBar} from '@/components/charts/period-bar';
import {PeriodBars} from '@/components/charts/period-bars';
import {MoneyWords} from '@/components/core/figure';
import {WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {MissingDays} from '@/features/banking/components/missing-days';
import {NewAccounts} from '@/features/banking/components/new-accounts';
import {DELTA} from '@/features/banking/components/spending-comparison';
import {categoryColour} from '@/features/banking/utils/bank-transaction-category-meta';
import {joinedAccounts} from '@/features/banking/utils/scope-notes';
import {
  type Calendar,
  LONGEST_RANGE_IN_A_YEAR,
  type ShownPeriod,
  monthNames,
  nameWithoutYear,
  periodSearch,
  shownPeriod,
} from '@/features/banking/utils/shown-period';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {type PageLink, useOpenerLinks} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {dayLabel} from '@/utils/day-labels';
import {centsMoney} from '@/utils/money';

import type {CategorySearch} from '../types/trends-search';
import {type CategoryBar, type CategoryFigures, mayHaveBars} from '../utils/category-figures';
import type {CategoryPeriod} from '../utils/category-periods';
import {PART, ReadingLabel} from './report-frame';
import {UncountedLink} from './uncounted-note';

const ABOVE_BARS = 'pt-5';
const SPENT: BarSeries = {label: 'Spent', tone: 'out'};
const AVERAGE = 'Average month';
const BAR_BONES = 12;

const openLabel = (month: ShownPeriod) => `Open ${nameWithoutYear(month)}`;
const LONGEST_OPEN_RANGE = `Open ${LONGEST_RANGE_IN_A_YEAR}`;

function monthLinks(bars: CategoryBar[], calendar: Calendar): LinkLabel {
  const labels = new Map(bars.map(({key, period}) => [key, openLabel(period)]));
  return {
    of: ({key}) => labels.get(key)!,
    room:
      calendar.startDay === 1
        ? monthNames(shownPeriod({}, calendar), openLabel, calendar.today)
        : [LONGEST_OPEN_RANGE],
  };
}

function Head({label, total, children}: {label: ReactNode; total: ReactNode; children: ReactNode}) {
  return (
    <>
      {label}
      <p className='@container min-h-total content-center'>{total}</p>
      <div className={DELTA}>{children}</div>
    </>
  );
}

export function LoadingCategorySpending({
  period,
  calendar,
  currency,
  isRoomKnown = true,
}: {
  period: CategoryPeriod;
  calendar: Calendar;
  currency: string;
  isRoomKnown?: boolean;
}) {
  return (
    <div aria-busy>
      <Head
        label={
          isRoomKnown ? (
            <ReadingLabel>Spent</ReadingLabel>
          ) : (
            <div className='flex min-h-link items-center font-text text-delta'>
              <WordBone className='w-24' />
            </div>
          )
        }
        total={<TotalBone />}
      >
        {mayHaveBars(period) && <WordBone className='w-44' />}
      </Head>
      {mayHaveBars(period) && (
        <div className={ABOVE_BARS}>
          <LoadingBars
            count={BAR_BONES}
            series={[SPENT]}
            currency={currency}
            linkLabel={monthLinks([], calendar)}
            by='month'
            isGrey
          />
        </div>
      )}
    </div>
  );
}

export function CategorySpending({
  category,
  search,
  figures: {total, average, by, bars},
  uncounted,
  months,
  calendar,
  period,
  names,
  drill,
}: {
  category: BankTransactionCategoryFilterValue;
  search: CategorySearch;
  figures: CategoryFigures;
  uncounted: number;
  months: ScopedBankTransactionBreakdown;
  calendar: Calendar;
  period: CategoryPeriod;
  names: (id: string) => string;
  drill: TransactionsSearch;
}) {
  const {today} = calendar;
  const linkFrom = useOpenerLinks(PART);
  const {opener} = useShownEntry();
  const [picked, setPicked] = useState<number | null>(() => {
    const left = bars.findIndex(({key}) => opener?.part === PART && opener.name === key);
    return left < 0 ? null : left;
  });
  const {baseCurrency, scope} = months;
  const currency = baseCurrency ?? 'EUR';
  const isPart = period.end >= today || scope.through! < period.end;
  const {accounts, compare} = search;
  const linkOf = ({period: {query}}: CategoryBar): PageLink => ({
    to: '/trends/categories/$category',
    params: {category},
    search: {...periodSearch(query), accounts, compare},
  });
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
  const joined = joinedAccounts(scope);
  const {missingDays} = scope;
  return (
    <>
      <Head
        label={
          <ReadingLabel
            note={
              <UncountedLink count={uncounted} currency={baseCurrency} search={drill} part={PART} />
            }
          >
            {isPart ? `Spent so far, to ${dayLabel(scope.through!)}` : 'Spent'}
          </ReadingLabel>
        }
        total={<Total amount={total / 100} currency={currency} />}
      >
        {average !== null && (
          <p>
            {AVERAGE}{' '}
            <span className='font-semibold text-ink'>
              <MoneyWords size='delta'>{centsMoney(average, currency)}</MoneyWords>
            </span>
          </p>
        )}
        {(joined.length > 0 || missingDays.length > 0) && (
          <p className='basis-full text-balance'>
            {joined.length > 0 && <NewAccounts accounts={joined} names={names} today={today} />}
            {joined.length > 0 && missingDays.length > 0 && '. '}
            {missingDays.length > 0 && (
              <MissingDays days={missingDays} names={names} today={today} />
            )}
          </p>
        )}
      </Head>
      {last && (
        <div className={ABOVE_BARS}>
          <PeriodBars
            label={`Spent per ${by}, ${bars[0].name} to ${last.name}`}
            bars={drawn}
            series={[{...SPENT, colour: categoryColour(category)}]}
            usual={
              by === 'month' && average !== null ? {label: AVERAGE, cents: average} : undefined
            }
            currency={currency}
            linkLabel={by === 'month' ? monthLinks(bars, calendar) : 'Open year'}
            by={by}
            at={picked ?? bars.length - 1}
            isPicked={picked !== null}
            onPick={setPicked}
          />
        </div>
      )}
    </>
  );
}
