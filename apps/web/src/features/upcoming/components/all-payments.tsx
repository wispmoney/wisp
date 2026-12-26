import type {BankTransactionCategory, RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {FittingText, type FittingTexts} from '@/components/core/fitting-text';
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

import {paidSince} from '../utils/cancelling';
import {type Hint, priceHint} from '../utils/price-hint';
import {groupBy} from '../utils/schedule';
import {leftOutLine, shortDay} from '../utils/words';
import {PaymentGroup} from './payment-group';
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

function endOf(series: RecurringSeries, today: string): FittingTexts {
  const rhythm = RECURRING_CADENCE_LABELS[series.cadence];
  const {cancellation, lastDate} = series;
  if (!cancellation) return [{text: `${rhythm} · last paid ${shortDay(lastDate, today)}`}];
  const day = shortDay(cancellation.on, today);
  return [
    {text: `${rhythm} · you cancelled this on ${day}`},
    {text: `You cancelled this on ${day}`},
    {text: `Cancelled ${day}`},
  ];
}

function paidAgain(series: RecurringSeries, today: string): Hint | null {
  const since = paidSince(series);
  if (since.length === 0) return null;
  return {text: `Paid again ${shortDay(since[since.length - 1].date, today)}`, tone: 'attention'};
}

export function PastRow({
  series,
  today,
  rows,
}: {
  series: RecurringSeries;
  today: string;
  rows: SeriesRows;
}) {
  return (
    <SeriesRow
      rows={rows}
      series={series}
      detail={<FittingText texts={endOf(series, today)} />}
      amount={signed(series, formatMoney(series.latestAmount, series.currency))}
      hint={paidAgain(series, today)}
      look='past'
    />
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

export function AllPaymentsBones() {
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

export function AllPayments({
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
  const {ended} = pastSeries(lists);
  const unconverted = expenses.unconvertedCount + income.unconvertedCount;
  const billsTotal = toCents(expenses.monthlyTotal);

  const row = (series: RecurringSeries) => {
    const {cadence, currency, monthlyEquivalent, nextExpectedDate} = series;
    const next = shortDay(nextExpectedDate, today);
    const showsEach =
      monthlyEquivalent !== null && (cadence !== 'MONTHLY' || currency !== baseCurrency);
    const each: Hint | null = showsEach ? {text: `${formatAmount(series)} each`} : null;
    return (
      <SeriesRow
        key={series.key}
        rows={rows}
        series={series}
        detail={
          <FittingText
            texts={[
              {text: `${RECURRING_CADENCE_LABELS[cadence]} · next ${next}`},
              {text: `Next ${next}`},
            ]}
          />
        }
        amount={signed(
          series,
          monthlyEquivalent === null ? formatAmount(series) : money(monthlyCents(series)),
        )}
        hint={priceHint(series) ?? each}
      />
    );
  };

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
      {categories.map(([key, series]) => (
        <PaymentGroup key={key} title={categoryLabel(key)} value={`${money(sum(series))} a month`}>
          {byCost(series).map(row)}
        </PaymentGroup>
      ))}
      {incomes.length > 0 && (
        <PaymentGroup title='Income' value={`+${money(sum(incomes))} a month`}>
          {byCost(incomes).map(row)}
        </PaymentGroup>
      )}
      {ended.length > 0 && (
        <div>
          <Fold title={`${ended.length} ended`}>
            <ul aria-label='Ended' className='pb-4'>
              {ended.map((series) => (
                <PastRow key={series.key} series={series} today={today} rows={rows} />
              ))}
            </ul>
          </Fold>
        </div>
      )}
    </div>
  );
}
