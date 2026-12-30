import {useQuery} from '@tanstack/react-query';
import type {BankImportList} from '@wisp/contracts';
import {useRef, useState} from 'react';

import {useMeasured} from '@/components/core/use-measured';
import {useKnownSize} from '@/hooks/use-known-size';
import {useWidth} from '@/hooks/use-width';

import {type OwnBank, ownBanks} from '../utils/own-banks';
import {heightLaidOutAs, readOwnBanksRoom, rememberOwnBanksRoom} from '../utils/own-banks-room';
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
  const {ref, width} = useWidth();
  const content = useRef<HTMLDivElement>(null);
  const [saved] = useState(readOwnBanksRoom);
  const isWhole = room > 0 && data?.length === room;
  useMeasured(
    content,
    isWhole ? 'own-banks' : null,
    () => [],
    (element) => rememberOwnBanksRoom(room, element),
  );
  return {
    own: data?.slice(0, room) ?? (isUnreadable ? [] : undefined),
    room,
    ref,
    content,
    minHeight: heightLaidOutAs(saved, {rows: room, width}),
  };
}
