import {useState} from 'react';

import {useCurrentAccountId} from '@/hooks/use-current-account';
import {useIsInTime} from '@/hooks/use-is-in-time';

type Drawn = {owner: string | undefined; round: string; hasNote: boolean};

export function useNoteWithList({
  round,
  isListIn,
  isListCurrent,
  isAnswered,
  hasNote,
}: {
  round: string;
  isListIn: boolean;
  isListCurrent: boolean;
  isAnswered: boolean;
  hasNote: boolean;
}) {
  const owner = useCurrentAccountId();
  const latest = {owner, round, hasNote};
  const [last, setLast] = useState<Drawn | null>(isListIn ? latest : null);
  const drawn = last?.owner === owner ? last : null;
  const isInTime = useIsInTime(isListIn && !drawn ? 'list' : null);
  const next = (): Drawn | null => {
    if (!isListIn) return null;
    if (!drawn) return isAnswered || !isInTime ? latest : null;
    if (isListCurrent && drawn.round !== round) return latest;
    return drawn.hasNote && !hasNote ? {...drawn, hasNote} : drawn;
  };
  const now = next();
  if (now !== last) setLast(now);
  return {
    isTogether: isListIn && !now,
    showsNote: hasNote && (now?.hasNote ?? true),
  };
}
