import {useEffect, useState} from 'react';

import {startFont} from '@/utils/start-font';

import {hasSectionCounts} from '../utils/section-counts';
import type {HomeSectionKey} from '../utils/section-layout';
import {useIsInTime} from './use-is-in-time';

export function useFirstVisit({
  sections,
  isRoomKnown,
  isFigureSettled,
  isAnswered,
}: {
  sections: HomeSectionKey[];
  isRoomKnown: boolean;
  isFigureSettled: boolean;
  isAnswered: (section: HomeSectionKey) => boolean;
}) {
  const [isFirst] = useState(() => !isRoomKnown || !hasSectionCounts(sections));
  const isInTime = useIsInTime({isNeeded: isFirst});
  const [hasHeadingFont, setHasHeadingFont] = useState(false);
  const [hasSettled, setHasSettled] = useState(!isFirst);
  const areAllAnswered = sections.every(isAnswered);
  if (!hasSettled && areAllAnswered && (hasHeadingFont || !isInTime)) setHasSettled(true);
  useEffect(() => {
    if (isFirst && isFigureSettled)
      void startFont('Newsreader Variable').then(() => setHasHeadingFont(true));
  }, [isFirst, isFigureSettled]);
  return {isFirst, isTogether: isInTime && !hasSettled, hasSettled};
}
