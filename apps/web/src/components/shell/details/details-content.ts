import type {ComponentType} from 'react';

import {type LazyCode, lazyCode} from '@/hooks/use-lazy-code';
import type {DetailsKind} from '@/utils/details-address';

import type {DetailsContentProps} from './details-frame';

export const DETAILS_CONTENT: Record<DetailsKind, LazyCode<ComponentType<DetailsContentProps>>> = {
  transaction: lazyCode(() =>
    import('./transaction-content').then((code) => code.TransactionContent),
  ),
  merchant: lazyCode(() => import('./merchant-content').then((code) => code.MerchantContent)),
  recurring: lazyCode(() => import('./recurring-content').then((code) => code.RecurringContent)),
  allRecurring: lazyCode(() =>
    import('./all-recurring-content').then((code) => code.AllRecurringContent),
  ),
  account: lazyCode(() => import('./account-content').then((code) => code.AccountContent)),
};
