import {useCallback, useEffect, useState} from 'react';

import {HttpError, NetworkError} from '@/utils/request-errors';

import type {FinderBank} from '../banks/finder-banks';

const LIST = '/guides/banks.json';

type Read = {banks?: FinderBank[]; error?: unknown};

async function readList(): Promise<Read> {
  try {
    const response = await fetch(LIST);
    if (!response.ok) return {error: new HttpError(response.status, LIST)};
    return {banks: (await response.json()) as FinderBank[]};
  } catch {
    return {error: new NetworkError()};
  }
}

export function useBankList() {
  const [{banks, error}, setRead] = useState<Read>({});
  const load = useCallback(() => readList().then(setRead), []);
  useEffect(() => void load(), [load]);
  return {banks, failure: error === undefined ? undefined : {error, retry: load}};
}
