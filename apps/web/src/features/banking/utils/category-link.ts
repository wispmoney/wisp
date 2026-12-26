import {linkOptions} from '@tanstack/react-router';
import type {SpendingComparison} from '@wisp/contracts';

import {categoryDrill} from './drill-links';
import {type ShownPeriod, calendarPeriodOf} from './shown-period';
import type {TransactionsSearch} from './spending-days';

export function categoryLink(
  category: string,
  {
    period,
    from,
    to,
    accounts,
    isPart = false,
    comparison = 'usual',
  }: {
    period: ShownPeriod;
    from: string;
    to: string;
    accounts: TransactionsSearch;
    isPart?: boolean;
    comparison?: SpendingComparison;
  },
) {
  const calendar = isPart || accounts.bankAccountIds ? null : calendarPeriodOf(period);
  return calendar === null
    ? linkOptions({
        to: '/transactions',
        search: {...categoryDrill(category, from, to), ...accounts},
      })
    : linkOptions({
        to: '/trends/categories/$category',
        params: {category},
        search: {period: calendar, compare: comparison === 'usual' ? undefined : comparison},
      });
}
