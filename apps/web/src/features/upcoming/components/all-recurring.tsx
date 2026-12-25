import type {BankTransactionCategory, RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import {addMonths, format} from 'date-fns';
import type {ReactNode} from 'react';

import {Fold} from '@/components/core/fold';
import {GroupHeading} from '@/components/core/group-heading';
import {WordBone} from '@/components/core/line-bone';
import {RowBones} from '@/components/core/row-bones';
import {Total} from '@/components/core/total';
import {RECURRING_CADENCE_LABELS} from '@/features/banking/types/recurring-series';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';
import {formatAmount, isCounted, signed} from '@/features/banking/utils/recurring-format';
import {pastSeries} from '@/features/banking/utils/recurring-month';
import {formatMoney, toCents} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

import {type Hint, priceHint} from '../utils/price-hint';
import {groupBy} from '../utils/schedule';
import {leftOutLine, shortDay} from '../utils/words';
import {SeriesRow, type SeriesRows} from './series-row';

const UNCATEGORIZED = 'UNCATEGORIZED';
const COST = 'Monthly bills cost about';

const categoryLabel = (key: string) =>
  key === UNCATEGORIZED
    ? 'Uncategorized'
    : BANK_TRANSACTION_CATEGORY_META[key as BankTransactionCategory].label;

const monthlyCents = ({monthlyEquivalent}: RecurringSeries) =>
  monthlyEquivalent === null ? 0 : toCents(monthlyEquivalent);
const sum = (series: RecurringSeries[]) =>
  series.reduce((total, one) => total + monthlyCents(one), 0);
const byCost = (series: RecurringSeries[]) =>
  [...series].sort((a, b) => monthlyCents(b) - monthlyCents(a));

function comingUp(bills: RecurringSeries[], today: string) {
  const end = format(addMonths(parseCalendarDate(`${today.slice(0, 7)}-01`), 12), 'yyyy-MM');
  return bills
    .filter(
      ({cadence, nextExpectedDate}) =>
        (cadence === 'QUARTERLY' || cadence === 'YEARLY') &&
        nextExpectedDate >= today &&
        nextExpectedDate.slice(0, 7) < end,
    )
    .sort(
      (a, b) =>
        a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.name.localeCompare(b.name),
    );
}

function Group({title, value, children}: {title: string; value?: string; children: ReactNode}) {
  return (
    <section aria-label={title}>
      <GroupHeading title={title} value={value} />
      <ul className='flex flex-col [&_button]:scroll-below-group'>{children}</ul>
    </section>
  );
}

function Costs({total, children}: {total: ReactNode; children: ReactNode}) {
  return (
    <section aria-label={COST} className='pt-3 font-text text-meta text-ink-quiet tabular-nums'>
      <p>{COST}</p>
      <div className='@container min-h-total content-center'>{total}</div>
      {children}
    </section>
  );
}

export function AllRecurringBones() {
  return (
    <div role='status' aria-label='Loading recurring payments' aria-busy>
      <div aria-hidden className='flex flex-col gap-4'>
        <Costs total={<Total amount={null} currency='EUR' />}>
          <WordBone className='w-32' />
        </Costs>
        {[3, 2, 2].map((count, index) => (
          <div key={index}>
            <GroupHeading title={<WordBone className='w-32' />} />
            <RowBones count={count} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AllRecurring({
  lists,
  today,
  rows,
}: {
  lists: RecurringSeriesLists;
  today: string;
  rows: SeriesRows;
}) {
  const {expenses, income} = lists;
  const {baseCurrency} = expenses;
  const money = (cents: number) => formatMoney(cents / 100, baseCurrency);
  const bills = expenses.series.filter(isCounted);
  const incomes = income.series.filter(isCounted);
  const categories = [...groupBy(bills, ({category}) => category ?? UNCATEGORIZED)].sort(
    (a, b) => sum(b[1]) - sum(a[1]),
  );
  const soon = comingUp(bills, today);
  const {ended, hidden} = pastSeries(lists);
  const unconverted = expenses.unconvertedCount + income.unconvertedCount;
  const billsTotal = toCents(expenses.monthlyTotal);

  const row = (series: RecurringSeries) => {
    const {cadence, currency, monthlyEquivalent, nextExpectedDate} = series;
    const showsEach =
      monthlyEquivalent !== null && (cadence !== 'MONTHLY' || currency !== baseCurrency);
    const each: Hint | null = showsEach ? {text: `${formatAmount(series)} each`} : null;
    return (
      <SeriesRow
        key={series.key}
        rows={rows}
        series={series}
        detail={`${RECURRING_CADENCE_LABELS[cadence]} · next ${shortDay(nextExpectedDate, today)}`}
        amount={signed(
          series,
          monthlyEquivalent === null ? formatAmount(series) : money(monthlyCents(series)),
        )}
        hint={priceHint(series) ?? each}
      />
    );
  };
  const past = [
    ['Ended', ended],
    ['Hidden', hidden],
  ] as const;

  return (
    <div className='flex flex-col gap-4'>
      <Costs
        total={
          baseCurrency ? (
            <Total amount={billsTotal / 100} currency={baseCurrency} />
          ) : (
            money(billsTotal)
          )
        }
      >
        <p>{money(billsTotal * 12)} a year</p>
        {unconverted > 0 && <p className='text-pretty'>{leftOutLine(unconverted)}</p>}
      </Costs>
      {soon.length > 0 && (
        <Group title='Coming up'>
          {soon.map((series) => (
            <SeriesRow
              key={series.key}
              rows={rows}
              series={series}
              detail={format(parseCalendarDate(series.nextExpectedDate), 'MMM')}
              amount={signed(series, formatAmount(series))}
            />
          ))}
        </Group>
      )}
      {categories.map(([key, series]) => (
        <Group key={key} title={categoryLabel(key)} value={`${money(sum(series))} a month`}>
          {byCost(series).map(row)}
        </Group>
      ))}
      {incomes.length > 0 && (
        <Group title='Income' value={`+${money(sum(incomes))} a month`}>
          {byCost(incomes).map(row)}
        </Group>
      )}
      {ended.length + hidden.length > 0 && (
        <div>
          <Fold
            title={[
              ended.length > 0 && `${ended.length} ended`,
              hidden.length > 0 && `${hidden.length} hidden`,
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            <div className='flex flex-col gap-2.75 pb-4'>
              {past.map(
                ([title, series]) =>
                  series.length > 0 && (
                    <Group key={title} title={title}>
                      {series.map((one) => (
                        <SeriesRow
                          key={one.key}
                          rows={rows}
                          series={one}
                          detail={`${RECURRING_CADENCE_LABELS[one.cadence]} · last paid ${format(parseCalendarDate(one.lastDate), 'd MMM yyyy')}`}
                          amount={signed(one, formatMoney(one.latestAmount, one.currency))}
                          look='past'
                        />
                      ))}
                    </Group>
                  ),
              )}
            </div>
          </Fold>
        </div>
      )}
    </div>
  );
}
