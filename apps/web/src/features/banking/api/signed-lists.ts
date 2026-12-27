import {dashboardQueryKeys} from './aggregate-query-keys';
import {merchantQueryKeys} from './merchant-query-keys';

export const SIGNED_LISTS = [
  dashboardQueryKeys.recentTransactions,
  dashboardQueryKeys.categoryTransactionsRoot,
  merchantQueryKeys.transactionsRoot,
] as const;
