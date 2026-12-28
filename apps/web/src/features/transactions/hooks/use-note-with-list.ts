import {useState} from 'react';

import {useIsInTime} from '@/hooks/use-is-in-time';

type Drawn = {round: string; hasNote: boolean};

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
  const [drawn, setDrawn] = useState<Drawn | null>(isListIn ? {round, hasNote} : null);
  const isInTime = useIsInTime(isListIn && !drawn ? 'list' : null);
  const next = (): Drawn | null => {
    if (!isListIn) return null;
    if (!drawn) return isAnswered || !isInTime ? {round, hasNote} : null;
    if (isListCurrent && drawn.round !== round) return {round, hasNote};
    return drawn.hasNote && !hasNote ? {...drawn, hasNote} : drawn;
  };
  const now = next();
  if (now !== drawn) setDrawn(now);
  return {
    isTogether: isListIn && !now,
    showsNote: hasNote && (now?.hasNote ?? true),
  };
}
