import {useState} from 'react';

import {useIsOnline} from '@/hooks/use-connection';
import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useIsInTime} from '@/hooks/use-is-in-time';

export type Waiting = {count: number; until: string};

type Drawn = {owner: string | undefined; round: string; room: Waiting | null};

export function useNoteWithList({
  round,
  isListIn,
  isListCurrent,
  isAnswered,
  isClosed,
  waiting,
}: {
  round: string;
  isListIn: boolean;
  isListCurrent: boolean;
  isAnswered: boolean;
  isClosed: boolean;
  waiting: Waiting | null;
}) {
  const owner = useCurrentAccountId();
  const isOnline = useIsOnline();
  const latest = {owner, round, room: isClosed ? null : waiting};
  const [last, setLast] = useState<Drawn | null>(isListIn ? latest : null);
  const drawn = last?.owner === owner ? last : null;
  const isInTime = useIsInTime(isListIn && !drawn ? 'list' : null);
  const next = (): Drawn | null => {
    if (!isListIn) return null;
    if (!drawn) return isAnswered || !isOnline || !isInTime ? latest : null;
    if (isListCurrent && drawn.round !== round) return latest;
    return drawn.room && isClosed ? {...drawn, room: null} : drawn;
  };
  const now = next();
  if (now !== last) setLast(now);
  return {
    isTogether: isListIn && !now,
    note: isClosed || (now && !now.room) ? null : waiting,
    room: now?.room ?? null,
  };
}
