import type {FetchStatus} from '@tanstack/react-query';
import {use, useState} from 'react';

import {WaitsForNothing, useIsInTime} from '@/hooks/use-is-in-time';

import {useSettledOnce} from './use-settled-once';

type BasisRead = {isPending: boolean; isError: boolean; fetchStatus: FetchStatus};

const isAnsweredNow = ({isPending, isError, fetchStatus}: BasisRead) =>
  !isPending && !isError && fetchStatus === 'idle';

export function useWaitsForNotes<Basis extends object>({
  round,
  isRoomKnown,
  hasTotal,
  hasFigures,
  hasFailed,
  areAnswersIn,
  basis,
  basisReads,
}: {
  round: string;
  isRoomKnown: boolean;
  hasTotal: boolean;
  hasFigures: boolean;
  hasFailed: boolean;
  areAnswersIn: boolean;
  basis: Basis;
  basisReads: BasisRead[];
}) {
  const waitsForNothing = use(WaitsForNothing);
  const [waits] = useState(!isRoomKnown && !waitsForNothing);
  const isTotalNew = useIsInTime(waits && hasTotal ? 'total' : null);
  const isAnswered = hasFigures && (areAnswersIn || !isTotalNew);
  const isTogether = !useSettledOnce(!waits || hasFailed || isAnswered);
  const isShown = waits && !isTogether && (hasFigures || hasFailed);
  const shows = isShown ? JSON.stringify([round, hasFigures]) : undefined;
  const [shown, setShown] = useState<{shows?: string; basis?: Basis}>({});
  if (shown.shows !== shows)
    setShown({shows, basis: isShown && !basisReads.every(isAnsweredNow) ? basis : undefined});
  return {isTogether, basis: (shown.shows === shows && shown.basis) || basis};
}
