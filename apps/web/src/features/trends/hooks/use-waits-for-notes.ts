import {use, useState} from 'react';

import {WaitsForNothing} from '@/hooks/use-is-in-time';

import {useSettledOnce} from './use-settled-once';

export function useWaitsForNotes({
  isRoomKnown,
  isAnswered,
}: {
  isRoomKnown: boolean;
  isAnswered: boolean;
}) {
  const waitsForNothing = use(WaitsForNothing);
  const [waits] = useState(!isRoomKnown && !waitsForNothing);
  return !useSettledOnce(!waits || isAnswered);
}
