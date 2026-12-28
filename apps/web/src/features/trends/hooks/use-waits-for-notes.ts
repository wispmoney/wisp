import type {ScopedSpendingPace} from '@wisp/contracts';
import {use, useState} from 'react';

import {type AccountNames, namesFrom} from '@/features/banking/api/use-spending-notes';
import {WaitsForNothing, useIsInTime} from '@/hooks/use-is-in-time';

import {useSettledOnce} from './use-settled-once';

type Drawn<Basis> = {
  round?: string;
  hasFailed?: boolean;
  basis?: Basis;
  total?: ScopedSpendingPace;
  accountNames?: AccountNames;
};

export function useWaitsForNotes<Basis extends object>({
  round,
  isRoomKnown,
  hasRoom,
  hasTotal,
  hasFigures,
  hasFailed,
  areAnswersIn,
  total,
  accountNames,
  basis,
}: {
  round: string;
  isRoomKnown: boolean;
  hasRoom: boolean;
  hasTotal: boolean;
  hasFigures: boolean;
  hasFailed: boolean;
  areAnswersIn: boolean;
  total: ScopedSpendingPace | undefined;
  accountNames: AccountNames;
  basis: Basis;
}) {
  const waitsForNothing = use(WaitsForNothing);
  const [waits] = useState(!isRoomKnown && !waitsForNothing);
  const isTotalNew = useIsInTime(waits && hasTotal ? 'total' : null);
  const isAnswered = hasFigures && (areAnswersIn || !isTotalNew);
  const isTogether = !useSettledOnce(!waits || hasFailed || isAnswered);

  const isDrawn = !isTogether && (hasRoom || hasFailed);
  const [drawn, setDrawn] = useState<Drawn<Basis>>({});
  const next = (): Drawn<Basis> => {
    if (!isDrawn) return drawn;
    if (drawn.round !== round || (drawn.hasFailed && hasFigures))
      return {round, hasFailed, basis, total, accountNames};
    const isNewTotal = total !== undefined && total !== drawn.total;
    if (!isNewTotal && (drawn.hasFailed || !hasFailed)) return drawn;
    return {
      ...drawn,
      hasFailed,
      ...(isNewTotal && {
        total,
        accountNames: new Map([...accountNames, ...drawn.accountNames!]),
      }),
    };
  };
  const now = next();
  if (now !== drawn) setDrawn(now);
  const isFixed = now.round === round;
  const shownNames = (isFixed && now.accountNames) || accountNames;
  return {
    isTogether,
    accountNames: shownNames,
    names: namesFrom(shownNames),
    ...((isFixed && now.basis) || basis),
  };
}
