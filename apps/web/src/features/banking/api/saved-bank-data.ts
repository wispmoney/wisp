import type {QueryKey} from '@tanstack/react-query';

import type {SavedRoots} from '@/utils/offline-storage';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {bankQueryKeys} from './query-keys';

const savedBankDataRoots: SavedRoots = new Map([
  [bankQueryKeys.connections[0], 'kept'],
  [bankQueryKeys.reportingCurrency[0], 'kept'],
  [bankQueryKeys.transactionsRoot[0], 'recent'],
  [bankQueryKeys.transactionRoot[0], 'recent'],
  [dashboardQueryKeys.root[0], 'recent'],
]);

export const savedBankRoots: SavedRoots = new Map([
  [bankQueryKeys.connectedBankLogos[0], 'kept'],
  [bankQueryKeys.bankLogoRoot[0], 'recent'],
  [bankQueryKeys.closedTasks[0], 'kept'],
  ...savedBankDataRoots,
]);

export const isSavedBankData = ({queryKey}: {queryKey: QueryKey}) =>
  savedBankDataRoots.has(queryKey[0]);
