import {linkOptions} from '@tanstack/react-router';
import type {ReportPeriodQuery, SpendingComparison} from '@wisp/contracts';

import {periodSearch} from './shown-period';

export const categoryLink = (
  category: string,
  {
    period,
    accounts,
    compare,
  }: {
    period: ReportPeriodQuery;
    accounts: string[] | undefined;
    compare?: Exclude<SpendingComparison, 'usual'>;
  },
) =>
  linkOptions({
    to: '/trends/categories/$category',
    params: {category},
    search: {
      ...periodSearch(period),
      accounts,
      compare,
    },
  });
