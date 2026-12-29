import {type RefObject, useState} from 'react';

import {amountsHaveRoom} from './calendar-weeks';
import {useMeasured, widthOf} from './use-measured';

const LENGTHS = {
  wide: ['exact', 'wholeOrAbout', 'whole', 'shortFrom10k', 'shortFrom10kNoCurrency'],
  compact: [
    'whole',
    'wholeNoCurrency',
    'shortFrom10k',
    'shortFrom10kNoCurrency',
    'shortestFrom10kNoCurrency',
    'shortFrom1k',
    'shortFrom1kNoCurrency',
  ],
} as const;
const SIDE_ROOM = {wide: 4, compact: 2} as const;

export type AmountLength = (typeof LENGTHS)[keyof typeof LENGTHS][number];
export type DayAmount = {
  texts: Readonly<Record<AmountLength, string>>;
  needsCurrency?: boolean;
};

export function useAmountLength(
  calendar: RefObject<HTMLElement | null>,
  look: keyof typeof LENGTHS,
  amounts: readonly DayAmount[],
) {
  const needsCurrency = amounts.some((amount) => amount.needsCurrency);
  const lengths = LENGTHS[look].filter(
    (length) => !needsCurrency || !length.endsWith('NoCurrency'),
  );
  const ruler = lengths.map((length) => ({
    length,
    texts: [...new Set(amounts.map(({texts}) => texts[length]))],
  }));
  const [shown, setShown] = useState({hasRoom: true, at: 0});
  useMeasured(
    calendar,
    JSON.stringify([look, ruler]),
    (element) => [...element.querySelectorAll('[data-day-room], [data-length]')],
    (_, [day, ...measured]) => {
      if (!day) return;
      const width = widthOf(day);
      const at = measured.findIndex((texts) => widthOf(texts) <= width - SIDE_ROOM[look]);
      const hasRoom = amountsHaveRoom(width, look === 'wide');
      setShown((last) => (last.at === at && last.hasRoom === hasRoom ? last : {hasRoom, at}));
    },
  );
  return {
    ruler,
    hasRoom: shown.hasRoom,
    length: shown.hasRoom ? lengths[shown.at] : undefined,
  };
}
