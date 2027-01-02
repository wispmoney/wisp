import type {ScopedSpendingPace} from '@wisp/contracts';
import type {ReactNode} from 'react';

import type {EmptyWords} from '@/components/core/empty-text';
import type {PickedDay} from '@/hooks/use-picked-day';
import {dayLabel} from '@/utils/day-labels';
import {unlessHidden} from '@/utils/hidden-amounts';
import {formatWholeMoney} from '@/utils/money';

import type {Against} from '../utils/against';
import {type ReadingDay, comingDays} from '../utils/reading-days';
import type {MissingRuns} from '../utils/scope-notes';
import {type ShownPeriod, totalColumn} from '../utils/shown-period';
import {flowLinks, spendingDays} from '../utils/spending-days';
import type {LineRoom} from './day-line';
import {PeriodReading} from './period-reading';
import {type AccountStarts, SpendingDelta} from './spending-comparison';

type SpendingReadingProps = {
  part: string;
  period: Pick<ShownPeriod, 'start' | 'end' | 'isRunning'>;
  today: string;
  pace: ScopedSpendingPace | undefined;
  unscoped: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  missingRooms: MissingRuns[];
  startedAccounts: AccountStarts;
  fallbackCurrency: string;
  names: (id: string) => string;
  chosen: string[] | undefined;
  pickedDay: PickedDay;
  isRoomKnown: boolean;
  areDatesKnown?: boolean;
  failed?: ReactNode;
  against: Against;
  deltaRoom?: (delta: ReactNode) => ReactNode;
  above?: (picked: ReadingDay | null) => ReactNode;
  figureRoom?: ReactNode;
  reasonRoom?: string[];
  lineRoom?: LineRoom;
  nothing?: EmptyWords;
  children?: (day: ReadingDay | undefined) => ReactNode;
};

export function SpendingReading({
  today,
  pace,
  unscoped,
  room,
  missingRooms,
  startedAccounts,
  names,
  chosen,
  against,
  deltaRoom = (delta) => delta,
  lineRoom,
  ...frame
}: SpendingReadingProps) {
  const compares = {against: against.value, today};
  const reading = pace && spendingDays(pace, compares);
  const rooms = unscoped ? [...room, unscoped] : room;
  const currency = pace?.baseCurrency ?? null;
  const ofWholePeriod = reading && comingDays(reading).pop()?.compared;
  const byTheEnd =
    against.value === 'usual' && ofWholePeriod != null
      ? unlessHidden(
          `${formatWholeMoney(ofWholePeriod / 100, currency)} by ${dayLabel(frame.period.end)}`,
          undefined,
        )
      : undefined;
  return (
    <PeriodReading
      view='spending'
      drawsCompared
      reading={reading}
      roomFor={unscoped && spendingDays(unscoped, compares)}
      currency={currency}
      pageStep={7}
      linksOf={({date}) => flowLinks(['SPENDING'], pace!, date, chosen)}
      words={{
        chart: 'Spending up to and including the day',
        figure: (day) => `Spending up to and including ${day}`,
        spoken: (amount) => `${amount} spent`,
        compared: against.name,
        comparedEnd: byTheEnd
          ? {shown: byTheEnd, spoken: `Usual for the whole period: ${byTheEnd}`}
          : undefined,
        nothing: (day) => `Nothing spent on ${day}`,
        ...lineRoom,
        table: {
          title: 'Day by day',
          caption: 'Spending by day, with links to its transactions',
          columns: {
            only: 'Spent',
            through: totalColumn(frame.period),
            compared: `${against.title} by then`,
          },
        },
      }}
      delta={(day) =>
        deltaRoom(
          <SpendingDelta
            {...{
              today,
              pace,
              room: rooms,
              missingRooms,
              startedAccounts,
              reading,
              day,
              names,
              against,
              isRunning: Boolean(frame.period.isRunning),
            }}
            currency={currency ?? frame.fallbackCurrency}
          />,
        )
      }
      {...frame}
    />
  );
}
