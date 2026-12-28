import {use, useState} from 'react';

import type {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {WaitsForNothing, useIsInTime} from '@/hooks/use-is-in-time';

import {useSettledOnce} from './use-settled-once';

type NotesBasis = Pick<
  ReturnType<typeof useSpendingNotes>,
  'names' | 'reachable' | 'startedAccounts'
>;

export function useWaitsForNotes({
  round,
  isRoomKnown,
  hasTotal,
  hasFigures,
  hasFailed,
  areAnswersIn,
  isBasisKnown,
  basis: {names, reachable, startedAccounts},
}: {
  round: string;
  isRoomKnown: boolean;
  hasTotal: boolean;
  hasFigures: boolean;
  hasFailed: boolean;
  areAnswersIn: boolean;
  isBasisKnown: boolean;
  basis: NotesBasis;
}) {
  const waitsForNothing = use(WaitsForNothing);
  const [waits] = useState(!isRoomKnown && !waitsForNothing);
  const isTotalNew = useIsInTime(waits && hasTotal ? 'total' : null);
  const isAnswered = hasFigures && (areAnswersIn || !isTotalNew);
  const isTogether = !useSettledOnce(!waits || hasFailed || isAnswered);
  const isShown = waits && !isTogether && (hasFigures || hasFailed);
  const shows = isShown ? JSON.stringify([round, hasFigures]) : undefined;
  const basis = {names, reachable, startedAccounts};
  const [shown, setShown] = useState<{shows?: string; basis?: NotesBasis}>({});
  if (shown.shows !== shows) setShown({shows, basis: isShown && !isBasisKnown ? basis : undefined});
  return {isTogether, basis: (shown.shows === shows && shown.basis) || basis};
}
