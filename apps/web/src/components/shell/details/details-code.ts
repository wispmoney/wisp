import {lazyRouteComponent} from '@tanstack/react-router';

import type {DetailsKind} from '@/utils/details-address';

export const DetailsSheet = lazyRouteComponent(() => import('./details-sheet'), 'DetailsSheet');

export const DETAILS_CONTENT = {
  transaction: lazyRouteComponent(() => import('./transaction-content'), 'TransactionContent'),
} satisfies Record<DetailsKind, unknown>;

export const loadDetailsCode = async (kind: DetailsKind) => {
  await Promise.all([DetailsSheet.preload?.(), DETAILS_CONTENT[kind].preload?.()]);
};
