import {use, useState} from 'react';

import {WaitsForNothing, useIsInTime} from '@/hooks/use-is-in-time';

import {useSettledOnce} from './use-settled-once';

export function useWaitsForNotes({
  isRoomKnown,
  hasTotal,
  hasFigures,
  hasFailed,
  areAnswersIn,
  areDatesKnown,
}: {
  isRoomKnown: boolean;
  hasTotal: boolean;
  hasFigures: boolean;
  hasFailed: boolean;
  areAnswersIn: boolean;
  areDatesKnown: boolean;
}) {
  const waitsForNothing = use(WaitsForNothing);
  const [waits] = useState(!isRoomKnown && !waitsForNothing);
  const isTotalNew = useIsInTime(waits && hasTotal ? 'total' : null);
  const isAnswered = hasFigures && (areAnswersIn || !isTotalNew);
  const isTogether = !useSettledOnce(!waits || hasFailed || isAnswered);
  const [keepsRoom, setKeepsRoom] = useState<boolean>();
  if (keepsRoom === undefined && hasFigures && !isTogether) setKeepsRoom(!waits || areDatesKnown);
  return {isTogether, keepsRoom: keepsRoom ?? true};
}
