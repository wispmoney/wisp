import type {FetchStatus} from '@tanstack/react-query';

import {NetworkError} from '@/utils/api';

const OFFLINE = new NetworkError();

export function orOffline<
  Read extends {isError: boolean; error: unknown; fetchStatus: FetchStatus},
>(read: Read) {
  if (read.isError || read.fetchStatus !== 'paused') return read;
  return {...read, isError: true, error: OFFLINE};
}
