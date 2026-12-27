import type {BankConnection, ReportingCurrency} from '@wisp/contracts';

import type {OutlineLook} from '@/components/shared/use-outline';
import type {Failure} from '@/hooks/use-held-failure';

import {failedFirstFetch, hasNoData, isArriving, isOnFirstFetch} from './first-fetch';

export type PageState =
  | {is: 'unread'}
  | {is: 'nothing'}
  | {is: 'asking'}
  | {is: 'recalculating'; currency: string | null}
  | {is: 'arriving' | 'late' | 'bankFailed'; connections: BankConnection[]}
  | {is: 'failed' | 'offline'; failure: Failure}
  | {is: 'data'};

export type PageFacts = {
  banks: BankConnection[] | undefined;
  banksFailure: Failure | undefined;
  deviceOffline: Failure | undefined;
  awaitsImportAnswer: boolean;
  settings: Pick<ReportingCurrency, 'currency' | 'setupRequired' | 'recalculating'> | undefined;
  isCurrencyKnown: boolean;
  hasData: boolean | undefined;
};

export function pageStateOf({
  banks,
  banksFailure,
  deviceOffline,
  awaitsImportAnswer,
  settings,
  isCurrencyKnown,
  hasData,
}: PageFacts): PageState {
  if (hasData !== true && banks && hasNoData(banks))
    return {is: awaitsImportAnswer ? 'unread' : 'nothing'};
  if (!isCurrencyKnown) return {is: 'unread'};
  if (settings?.setupRequired && settings.currency === null) return {is: 'asking'};

  const fetching = banks?.filter(isOnFirstFetch) ?? [];
  const failed = banks?.filter(failedFirstFetch) ?? [];
  const isWithoutAnswer = !banks || fetching.length > 0 || failed.length > 0;
  if (hasData === false && isWithoutAnswer && deviceOffline)
    return {is: 'offline', failure: deviceOffline};
  if (hasData === false && fetching.length > 0)
    return {is: fetching.some(isArriving) ? 'arriving' : 'late', connections: fetching};
  if (settings?.recalculating && !deviceOffline)
    return {is: 'recalculating', currency: settings.currency};
  if (hasData === true) return {is: 'data'};
  if (!banks && !banksFailure) return {is: 'unread'};
  if (hasData === undefined) return {is: fetching.length > 0 && !deviceOffline ? 'unread' : 'data'};
  if (banksFailure && !banks) return {is: 'failed', failure: banksFailure};
  return failed.length > 0 ? {is: 'bankFailed', connections: failed} : {is: 'data'};
}

export const outlineLookOf = ({is}: PageState): OutlineLook =>
  is === 'unread' || is === 'arriving' || is === 'recalculating' ? 'sweep' : 'still';
