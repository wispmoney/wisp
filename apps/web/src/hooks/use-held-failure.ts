import type {FetchStatus} from '@tanstack/react-query';
import {useEffect, useState} from 'react';

import {NetworkError} from '@/utils/request-errors';

export const DEVICE_OFFLINE = new NetworkError();
export const WISP_UNREACHABLE = new NetworkError();
const isWaiting = (error: unknown) => error === DEVICE_OFFLINE || error === WISP_UNREACHABLE;

export type Failure = {error: unknown; retry: () => unknown};

type ReadState = {
  isError: boolean;
  error: unknown;
  fetchStatus: FetchStatus;
};
export type Read = ReadState & {refetch: () => unknown};
export type ReadOfData = Read & {data: unknown; isPlaceholderData: boolean};

type Press = {end: () => void; retried: unknown};
export type HeldFailure = {error: unknown; press: Press | null; hasAnswer: boolean};

const LOADED: ReadState = {isError: false, error: null, fetchStatus: 'idle'};
const NOTHING_ELSE = {missing: false, reads: []};

// TanStack Query: refetching a query that holds no data resets its error until the fetch settles.
export function failureOf(
  read: ReadState,
  section: {missing: boolean; reads: ReadState[]},
  held: HeldFailure | null,
  isDeviceOnline: boolean,
): HeldFailure | null {
  const others = section.reads;
  const isAtRest = [read, ...others].every(({fetchStatus}) => fetchStatus === 'idle');
  const isPressOver = !held?.press || (held.hasAnswer && isAtRest);
  const {press, hasAnswer} = isPressOver ? {press: null, hasAnswer: false} : held;
  const needed = section.missing ? others : [];
  const isLoading = [read, ...needed].some(({fetchStatus}) => fetchStatus === 'fetching');
  const waiting = press ? [read, ...others] : [read, ...(isLoading ? [] : needed)];
  if (waiting.some(({fetchStatus}) => fetchStatus === 'paused')) {
    if (!isDeviceOnline) return {error: DEVICE_OFFLINE, press, hasAnswer};
    if (press && isWaiting(held?.error)) return held;
    return {error: WISP_UNREACHABLE, press, hasAnswer};
  }
  const isNewError = !press || hasAnswer || read.error !== press.retried;
  if (read.isError && isNewError) return {error: read.error, press, hasAnswer};
  if (press) return held;
  const failedOther = isAtRest && needed.find(({isError}) => isError);
  if (failedOther) return {error: failedOther.error, press, hasAnswer};
  const isTryingAgain = isLoading && held && !isWaiting(held.error);
  return isTryingAgain ? {error: held.error, press, hasAnswer} : null;
}

export function useHeldFailure(
  read: ReadOfData,
  {
    scope = '',
    countsFailedRefresh = false,
    section = NOTHING_ELSE,
  }: {
    scope?: string;
    countsFailedRefresh?: boolean;
    section?: {missing: boolean; reads: Read[]};
  } = {},
): Failure | undefined {
  const [last, setLast] = useState<{failure: HeldFailure | null; scope: string}>({
    failure: null,
    scope,
  });
  const held = last.scope === scope ? last.failure : null;
  const missing =
    read.data === undefined || read.isPlaceholderData || (countsFailedRefresh && read.isError);
  const failure =
    missing || section.missing
      ? failureOf(missing ? read : LOADED, section, held, navigator.onLine)
      : null;
  if (
    last.scope !== scope ||
    last.failure?.error !== failure?.error ||
    last.failure?.press !== failure?.press ||
    last.failure?.hasAnswer !== failure?.hasAnswer
  )
    setLast({failure, scope});
  const press = failure?.press;
  useEffect(() => () => press?.end(), [press]);
  if (!failure) return undefined;
  const retry = () =>
    new Promise<void>((end) => {
      const press = {end, retried: read.error};
      const error = navigator.onLine ? failure.error : DEVICE_OFFLINE;
      setLast({failure: {error, press, hasAnswer: false}, scope});
      const unread = section.reads.filter((one) => one.isError || one.fetchStatus === 'paused');
      const answered = () =>
        setLast((now) =>
          now.failure?.press === press ? {...now, failure: {...now.failure, hasAnswer: true}} : now,
        );
      void Promise.allSettled([read, ...unread].map((one) => one.refetch())).then(answered);
    });
  return {error: failure.error, retry};
}
