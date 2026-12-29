import {useState} from 'react';

import {hasAccountCount, hasChosenCounts, hasSectionCounts} from '../utils/section-counts';
import type {HomeSectionKey} from '../utils/section-names';
import {useHeadingFont} from './use-heading-font';

type Part = HomeSectionKey | 'spending' | 'balance';

const isSection = (part: Part): part is HomeSectionKey => part !== 'spending' && part !== 'balance';

export function useFirstVisit({
  columns,
  isChosen,
  isRoomKnown,
  isInTime,
  isFigureSettled,
  isAnswered: isPartAnswered,
}: {
  columns: Part[][];
  isChosen: boolean;
  isRoomKnown: boolean;
  isInTime: boolean;
  isFigureSettled: boolean;
  isAnswered: (part: HomeSectionKey | 'balance') => boolean;
}) {
  const parts = columns.flat();
  const [{hasSizes, isFirst}] = useState(() => {
    const sections = parts.filter(isSection);
    const hasAccounts = !parts.includes('balance') || hasAccountCount();
    const hasUsual = hasAccounts && hasSectionCounts(sections);
    return {
      hasSizes: hasUsual || (isChosen && hasAccounts && hasChosenCounts(sections)),
      isFirst: !isRoomKnown || !hasUsual,
    };
  });
  const isAnswered = (part: Part) =>
    part === 'spending' ? hasSizes || isFigureSettled : isPartAnswered(part);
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
    hasSizes,
    isOpen: (key: HomeSectionKey) => !isFirst || opened.includes(key) || ready.includes(key),
    isPlaced: (key: HomeSectionKey) => !isFirst || (!isTogether && waiting.includes(key)),
  };
}
