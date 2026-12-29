import type {RecurringSeries, RecurringSeriesList, RecurringSeriesLists} from '@wisp/contracts';

function inOwnCurrency(series: RecurringSeries, isAddedUp: boolean): RecurringSeries {
  const due = <Payment extends {amount: string | null}>(payments: Payment[]) =>
    payments.map((payment) => ({...payment, amount: isAddedUp ? series.typicalAmount : null}));
  const known = [...series.recentPayments];
  const takePaid = (day: string) => {
    const paid = known.find(({date}) => date === day);
    if (!paid) return null;
    known.splice(known.indexOf(paid), 1);
    return paid.amount;
  };
  const {thisMonth, nextMonth, dueAfterNextMonth} = series;
  return {
    ...series,
    thisMonth: thisMonth && {
      ...thisMonth,
      due: due(thisMonth.due),
      paid: thisMonth.paid.map((payment) => ({
        ...payment,
        amount: isAddedUp ? takePaid(payment.date) : null,
      })),
    },
    nextMonth: nextMonth && {...nextMonth, due: due(nextMonth.due)},
    dueAfterNextMonth: due(dueAfterNextMonth),
  };
}

export function withOwnAmounts(lists: RecurringSeriesLists): RecurringSeriesLists {
  const all = [...lists.expenses.series, ...lists.income.series];
  const [first, ...others] = new Set(all.map(({currency}) => currency));
  const shared = others.length === 0 && first ? first : null;
  const own = (list: RecurringSeriesList): RecurringSeriesList => ({
    ...list,
    baseCurrency: shared,
    unconvertedCount: 0,
    series: list.series.map((series) => inOwnCurrency(series, shared !== null)),
  });
  return {expenses: own(lists.expenses), income: own(lists.income)};
}
