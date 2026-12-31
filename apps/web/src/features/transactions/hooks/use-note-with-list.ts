import {useState} from 'react';

import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useIsInTime} from '@/hooks/use-is-in-time';

export type Waiting = {count: number; until: string};

type Drawn = {
  owner: string | undefined;
  round: string;
  room: Waiting | null;
  hasNote: boolean;
};

export function useNoteWithList({
  round,
  isListIn,
  isListCurrent,
  isAnswered,
  isClosed,
  isClosing,
  waiting,
}: {
  round: string;
  isListIn: boolean;
  isListCurrent: boolean;
  isAnswered: boolean;
  isClosed: boolean;
  isClosing: boolean;
  waiting: Waiting | null;
}) {
  const owner = useCurrentAccountId();
  const isOnline = useIsOnline();
  const open = isClosed ? null : waiting;
  const latest = {owner, round, room: open, hasNote: open !== null};
  const [last, setLast] = useState<Drawn | null>(isListIn ? latest : null);
  const drawn = last?.owner === owner ? last : null;
  const isInTime = useIsInTime(isListIn && !drawn ? 'list' : null);
  const next = (): Drawn | null => {
    if (!isListIn) return null;
    if (!drawn) return isAnswered || !isOnline || !isInTime ? latest : null;
    if (drawn.round !== round) return isListCurrent ? latest : drawn;
    if (isClosing) return drawn;
    const room = isClosed ? null : drawn.room;
    const hasNote = drawn.hasNote && open !== null;
    return room === drawn.room && hasNote === drawn.hasNote ? drawn : {...drawn, room, hasNote};
  };
  const now = next();
  if (now !== last) setLast(now);
  return {
    isTogether: isListIn && !now,
    note: now && !now.hasNote ? null : open,
    room: now && !isClosing ? now.room : open,
  };
}
