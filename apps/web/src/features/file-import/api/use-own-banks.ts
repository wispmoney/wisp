import {useQuery} from '@tanstack/react-query';
import type {BankImportList} from '@wisp/contracts';
import {useState} from 'react';

import {useKnownSize} from '@/hooks/use-known-size';

import {type OwnBank, ownBanks} from '../utils/own-banks';
import {bankImportsQueryOptions} from './use-bank-imports';

const banksOf = ({imports}: BankImportList) => ownBanks(imports);

const KNOWN = {...bankImportsQueryOptions, enabled: false, select: banksOf} as const;

export function useOwnBanksOnArrival(): readonly OwnBank[] {
  const {data} = useQuery(KNOWN);
  const [known] = useState(data ?? []);
  return known;
}

export function useOwnBanks() {
  const {data, isError, fetchStatus} = useQuery(KNOWN);
  const isUnreadable = fetchStatus === 'paused' || (isError && fetchStatus !== 'fetching');
  const count = useKnownSize('own-banks', data?.length) ?? 0;
  const [room] = useState(!data && isUnreadable ? 0 : count);
  return {own: data?.slice(0, room) ?? (isUnreadable ? [] : undefined), room};
}
