import type {
  BankTransactionCategoryFilterValue,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {type ReactNode, useState} from 'react';

import {BarReadingRoom, LoadingBars} from '@/components/charts/bars-frame';
import {EmptyChart} from '@/components/charts/empty-chart';
import type {BarSeries, LinkLabel, PeriodBar} from '@/components/charts/period-bar';
import {PeriodBars} from '@/components/charts/period-bars';
import type {EmptyWords} from '@/components/core/empty-text';
import {MoneyWords} from '@/components/core/figure';
import {WordBone} from '@/components/core/line-bone';
import {Total, TotalBone} from '@/components/core/total';
import {CoverNote} from '@/features/banking/components/cover-note';
import {type AccountStarts, DELTA} from '@/features/banking/components/spending-comparison';
import {categoryColour} from '@/features/banking/utils/bank-transaction-category-meta';
import {joinedAccounts} from '@/features/banking/utils/scope-notes';
import {
  type Calendar,
  LONGEST_RANGE_IN_A_YEAR,
  type ShownPeriod,
  monthNames,
  nameUntil,
  nameWithoutYear,
  periodSearch,
  shownPeriod,
  soFar,
} from '@/features/banking/utils/shown-period';
import type {TransactionsSearch} from '@/features/banking/utils/spending-days';
import {type PageLink, useOpenerLinks} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {cn} from '@/utils/cn';
import {centsMoney} from '@/utils/money';
import {formatMonth} from '@/utils/month';

import type {CategorySearch} from '../types/trends-search';
import {type CategoryBar, type CategoryFigures, mayHaveBars} from '../utils/category-figures';
import {type CategoryPeriod, datesUnsaid, monthsOf} from '../utils/category-periods';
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

function Head({label, total, below}: {label: ReactNode; total: ReactNode; below: ReactNode}) {
  return (
    <>
      {label}
      <p className='@container min-h-total content-center'>{total}</p>
      {below && <div className={DELTA}>{below}</div>}
    </>
  );
}

export function LoadingCategorySpending({
  period,
  calendar,
  currency,
  joined,
  names,
  isRoomKnown = true,
}: {
  period: CategoryPeriod;
  calendar: Calendar;
  currency: string;
  joined: AccountStarts;
  names: (id: string) => string;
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
        below={
          (mayHaveBars(period) || joined.length > 0) && (
            <>
              {mayHaveBars(period) && <WordBone className='w-44' />}
              {joined.length > 0 && (
                <p aria-hidden className='invisible basis-full text-pretty'>
                  <CoverNote newAccounts={joined} names={names} />
                </p>
              )}
            </>
          )
        }
      />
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

export function EmptyCategorySpending({
  period,
  calendar,
  currency,
  words,
}: {
  period: CategoryPeriod;
  calendar: Calendar;
  currency: string;
  words: EmptyWords;
}) {
  const hasBars = mayHaveBars(period);
  return (
    <EmptyChart
      {...words}
      hasNoChart={!hasBars}
      room={
        <>
          <Head
            label={<ReadingLabel>Spent</ReadingLabel>}
            total={<TotalBone />}
            below={hasBars && AVERAGE}
          />
          {hasBars && (
            <div className={cn(ABOVE_BARS, '@container font-text')}>
              <BarReadingRoom series={[SPENT]} currency={currency} by='month' />
            </div>
          )}
        </>
      }
      dates={monthsOf(period, calendar).map(({start}) => ({
        key: start,
        label: formatMonth(start.slice(0, 7), 'MMM yyyy'),
      }))}
    />
  );
}

export function CategorySpending({
  category,
  search,
  figures,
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
  const {total, average, by, bars} = figures;
  const linkFrom = useOpenerLinks(PART);
  const {opener} = useShownEntry();
  const [picked, setPicked] = useState<number | null>(() => {
    const left = bars.findIndex(({key}) => opener?.part === PART && opener.name === key);
    return left < 0 ? null : left;
  });
  const {baseCurrency, scope} = months;
  const currency = baseCurrency ?? 'EUR';
  const isRunning = period.end >= today;
  const through = scope.through!;
  const isPart = isRunning || through < period.end;
  const dates = datesUnsaid(figures, through, period, calendar);
  const partLabel = isPart ? nameUntil('Spent', {isRunning}, through) : 'Spent';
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
  const [first, last] = [bars[0], bars[bars.length - 1]];
  const joined = joinedAccounts(scope);
  const {missingDays} = scope;
  const hasNote = joined.length > 0 || missingDays.length > 0;
  const below = (mayHaveBars(period) || hasNote) && (
    <>
      {average !== null && (
        <p>
          {AVERAGE}{' '}
          <span className='font-semibold text-ink'>
            <MoneyWords size='delta'>{centsMoney(average, currency)}</MoneyWords>
          </span>
        </p>
      )}
      {hasNote && (
        <p className='basis-full text-pretty'>
          <CoverNote newAccounts={joined} missingDays={missingDays} names={names} />
        </p>
      )}
    </>
  );
  return (
    <>
      <Head
        label={
          <ReadingLabel
            note={
              <UncountedLink count={uncounted} currency={baseCurrency} search={drill} part={PART} />
            }
          >
            {dates ? `Spent${soFar({isRunning})}, ${dates}` : partLabel}
          </ReadingLabel>
        }
        total={<Total amount={total / 100} currency={currency} />}
        below={below}
      />
      {first && last && (
        <div className={ABOVE_BARS}>
          <PeriodBars
            label={`Spent per ${by}, ${first.name} to ${last.name}`}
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
