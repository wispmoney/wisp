import {useState} from 'react';

import {hasAccountCount, hasSectionCounts} from '../utils/section-counts';
import type {HomeSectionKey} from '../utils/section-names';
import {useHeadingFont} from './use-heading-font';

type Part = HomeSectionKey | 'balance';

export function useFirstVisit({
  columns,
  isRoomKnown,
  isInTime,
  isFigureSettled,
  isAnswered,
}: {
  columns: Part[][];
  isRoomKnown: boolean;
  isInTime: boolean;
  isFigureSettled: boolean;
  isAnswered: (part: Part) => boolean;
}) {
  const parts = columns.flat();
  const [isFirst] = useState(
    () =>
      !isRoomKnown ||
      !hasSectionCounts(parts.filter((part) => part !== 'balance')) ||
      (parts.includes('balance') && !hasAccountCount()),
  );
  const hasHeadingFont = useHeadingFont(isFirst && isFigureSettled);
  const [opened, setOpened] = useState<Part[]>([]);
  const isTogether = isInTime && !(parts.every(isAnswered) && hasHeadingFont);
  const waiting = columns.map((column) => column.find((key) => !isAnswered(key)));
  const ready = isTogether
    ? []
    : columns.flatMap((column, index) => {
        const next = waiting[index];
        return next === undefined ? column : column.slice(0, column.indexOf(next));
      });
  const newlyOpen = isFirst ? ready.filter((key) => !opened.includes(key)) : [];
  if (newlyOpen.length > 0) setOpened([...opened, ...newlyOpen]);
  return {
    isOpen: (key: HomeSectionKey) => !isFirst || opened.includes(key) || ready.includes(key),
    isPlaced: (key: HomeSectionKey) => !isFirst || (!isTogether && waiting.includes(key)),
  };
}
