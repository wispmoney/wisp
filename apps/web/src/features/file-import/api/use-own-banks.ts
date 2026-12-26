import {useQuery} from '@tanstack/react-query';
import type {BankImportList} from '@wisp/contracts';
import {useState} from 'react';

import {type OwnBank, ownBanks} from '../utils/own-banks';
import {bankImportsQueryOptions} from './use-bank-imports';

const banksOf = ({imports}: BankImportList) => ownBanks(imports);

const KNOWN = {...bankImportsQueryOptions, enabled: false, select: banksOf} as const;

export function useOwnBanksOnArrival(): readonly OwnBank[] {
  const {data} = useQuery(KNOWN);
  const [known] = useState(data ?? []);
  return known;
}

export function useOwnBanks(): readonly OwnBank[] | null {
  const {data, fetchStatus, failureCount} = useQuery(KNOWN);
  const [held, setHeld] = useState<readonly OwnBank[] | null>(null);
  const isWaiting = !data && fetchStatus === 'fetching' && failureCount === 0;
  if (held === null && !isWaiting) setHeld(data ?? []);
  return held;
}
