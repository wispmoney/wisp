import {linkOptions} from '@tanstack/react-router';
import type {ReportPeriodQuery, SpendingComparison} from '@wisp/contracts';

import {periodSearch} from './shown-period';

export const categoryLink = (
  category: string,
  {
    period,
    accounts,
    comparison = 'usual',
  }: {
    period: ReportPeriodQuery;
    accounts: string[] | undefined;
    comparison?: SpendingComparison;
  },
) =>
  linkOptions({
    to: '/trends/categories/$category',
    params: {category},
    search: {
      ...periodSearch(period),
      accounts,
      compare: comparison === 'usual' ? undefined : comparison,
    },
  });
