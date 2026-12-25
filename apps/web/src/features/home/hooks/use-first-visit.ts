import {useEffect, useState} from 'react';

import {startFont} from '@/utils/start-font';

import {hasSectionCounts} from '../utils/section-counts';
import type {HomeSectionKey} from '../utils/section-layout';

const TOGETHER_FOR_MS = 2000;

export function useFirstVisit({
  sections,
  isNotesRoomKnown,
  isFigureSettled,
  isAnswered,
}: {
  sections: HomeSectionKey[];
  isNotesRoomKnown: boolean;
  isFigureSettled: boolean;
  isAnswered: (section: HomeSectionKey) => boolean;
}) {
  const [isFirst] = useState(() => !isNotesRoomKnown || !hasSectionCounts(sections));
  const [isInTime, setIsInTime] = useState(isFirst);
  const [hasHeadingFont, setHasHeadingFont] = useState(false);
  const [hasSettled, setHasSettled] = useState(!isFirst);
  const areAllAnswered = sections.every(isAnswered);
  if (!hasSettled && areAllAnswered && (hasHeadingFont || !isInTime)) setHasSettled(true);
  useEffect(() => {
    if (!isFirst) return;
    const timer = window.setTimeout(() => setIsInTime(false), TOGETHER_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [isFirst]);
  useEffect(() => {
    if (isFirst && isFigureSettled)
      void startFont('Newsreader Variable').then(() => setHasHeadingFont(true));
  }, [isFirst, isFigureSettled]);
  return {isFirst, isTogether: isInTime && !hasSettled, hasSettled};
}
