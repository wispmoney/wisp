import {lazyRouteComponent} from '@tanstack/react-router';

import type {DetailsKind} from '@/utils/details-address';

export const DETAILS_CONTENT = {
  transaction: lazyRouteComponent(() => import('./transaction-content'), 'TransactionContent'),
  merchant: lazyRouteComponent(() => import('./merchant-content'), 'MerchantContent'),
  recurring: lazyRouteComponent(() => import('./recurring-content'), 'RecurringContent'),
  allRecurring: lazyRouteComponent(() => import('./all-recurring-content'), 'AllRecurringContent'),
  account: lazyRouteComponent(() => import('./account-content'), 'AccountContent'),
} satisfies Record<DetailsKind, unknown>;

export const loadDetailsContent = async (kind: DetailsKind) => {
  await DETAILS_CONTENT[kind].preload?.();
};
