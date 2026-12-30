import type {BankConnection, ReportingCurrency} from '@wisp/contracts';

import type {Failure} from '@/hooks/use-held-failure';

import {failedFirstFetch, hasNoData, isArriving, isOnFirstFetch} from './first-fetch';

type FirstState =
  | {is: 'unread'}
  | {is: 'firstFetch'; isLate: boolean; connections: BankConnection[]; now: number}
  | {is: 'bankFailed'; connections: BankConnection[]; now: number}
  | {is: 'failed' | 'offline'; failure: Failure}
  | {is: 'allHidden'}
  | {is: 'data'};

export type PageState =
  | FirstState
  | {is: 'nothing'}
  | {is: 'asking'; otherwise: FirstState}
  | {is: 'recalculating'; currency: string | null; otherwise: FirstState};

export type PageFacts = {
  now: number;
  banks: BankConnection[] | undefined;
  areAllHidden: boolean;
  banksFailure: Failure | undefined;
  offline: Failure | undefined;
  awaitsImportAnswer: boolean;
  settings: Pick<ReportingCurrency, 'currency' | 'setupRequired' | 'recalculating'> | undefined;
  isCurrencyKnown: boolean;
  hasData: boolean | 'failed' | undefined;
};

function firstStateOf({
  now,
  banks,
  areAllHidden,
  banksFailure,
  offline,
  hasData,
}: PageFacts): FirstState {
  const fetching = banks?.filter(isOnFirstFetch) ?? [];
  const failed = banks?.filter(failedFirstFetch) ?? [];
  const isWithoutData = !banks || fetching.length > 0 || failed.length > 0;
  if (hasData === false && isWithoutData && offline) return {is: 'offline', failure: offline};
  if (hasData === false && fetching.length > 0)
    return {
      is: 'firstFetch',
      isLate: !fetching.some((one) => isArriving(one, now)),
      connections: fetching,
      now,
    };
  if (hasData === true) return {is: 'data'};
  if (!banks && !banksFailure) return {is: 'unread'};
  if (areAllHidden && failed.length === 0) return {is: 'allHidden'};
  if (hasData === undefined) return {is: banks && isWithoutData && !offline ? 'unread' : 'data'};
  if (hasData === false && banksFailure && !banks) return {is: 'failed', failure: banksFailure};
  const mayHaveOwnData = hasData === 'failed' && banks?.some((one) => !failedFirstFetch(one));
  if (failed.length > 0 && fetching.length === 0 && !offline && !mayHaveOwnData)
    return {is: 'bankFailed', connections: failed, now};
  return {is: 'data'};
}

export function pageStateOf(facts: PageFacts): PageState {
  const {banks, awaitsImportAnswer, settings, isCurrencyKnown, hasData, offline} = facts;
  if (hasData !== true && banks && hasNoData(banks))
    return {is: awaitsImportAnswer ? 'unread' : 'nothing'};
  if (!isCurrencyKnown) return {is: 'unread'};
  const otherwise = firstStateOf(facts);
  if (settings?.setupRequired && settings.currency === null) return {is: 'asking', otherwise};
  if (['offline', 'firstFetch', 'bankFailed', 'allHidden'].includes(otherwise.is)) return otherwise;
  if (settings?.recalculating && !offline)
    return {is: 'recalculating', currency: settings.currency, otherwise};
  return otherwise;
}

export const withoutCurrency = (state: PageState) =>
  'otherwise' in state ? state.otherwise : state;

export const isMessageAlone = (state: PageState) =>
  ['nothing', 'asking', 'bankFailed', 'allHidden'].includes(state.is) ||
  (state.is === 'firstFetch' && state.isLate);
