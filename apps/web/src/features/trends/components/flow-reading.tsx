import {useQuery} from '@tanstack/react-query';
import type {ReactNode} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';
import {CoverNote} from '@/features/banking/components/cover-note';
import {PeriodReading, type ReadingWords} from '@/features/banking/components/period-reading';
import {Comparison, DeltaBone} from '@/features/banking/components/spending-comparison';
import {type Against, usualByOf} from '@/features/banking/utils/against';
import {reportLineRoom} from '@/features/banking/utils/line-room';
import {noTotal} from '@/features/banking/utils/missing-rates';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {joinedInside, missingOn} from '@/features/banking/utils/scope-notes';
import {comparedPeriod, nameUntil, totalColumn} from '@/features/banking/utils/shown-period';
import {comparedPace, flowLinks, newAccountsOf} from '@/features/banking/utils/spending-days';
import {uncomparedIn} from '@/features/banking/utils/uncompared';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

import {summaryQuery} from '../api/report-reads';
import {useSettledOnce} from '../hooks/use-settled-once';
import {type Flow, flowDays} from '../utils/flow-days';
import {missingRateRooms} from '../utils/missing-rate-rooms';
import {LeftOverRoom, LeftOverSoFar} from './in-and-out';
import {comparedOnceEnded, flowAgainst} from './report-against';
import {EarlierDelta, PART, ReadingLabel, type ReadingProps, UnfinishedNote} from './report-frame';
import {UncountedNote} from './uncounted-note';

const VIEWS: Record<
  Flow,
  {
    name: string;
    failed: string;
    flows: ('INCOME' | 'SPENDING')[];
    words: Omit<ReadingWords, 'compared' | 'table'>;
    caption: string;
    column: string;
  }
> = {
  income: {
    name: 'Income',
    failed: "Couldn't load your income",
    flows: ['INCOME'],
    words: {
      chart: 'Income up to and including the day',
      figure: (day) => `Income up to and including ${day}`,
      spoken: (amount) => `${amount} came in`,
      nothing: (day) => `No income on ${day}`,
    },
    caption: 'Income by day, with links to its transactions',
    column: 'Income',
  },
  'left-over': {
    name: 'Left over',
    failed: "Couldn't load what is left over",
    flows: ['INCOME', 'SPENDING'],
    words: {
      chart: 'Left over up to and including the day',
      figure: (day) => `Left over up to and including ${day}`,
      spoken: (amount) => `${amount} left over`,
      nothing: (day) => `Nothing in or out on ${day}`,
    },
    caption: 'Left over by day, with links to its transactions',
    column: 'Left over',
  },
};

function useFlowDays(
  flow: Flow,
  {today, calendar, period, choice, round, pace}: ReadingProps,
  against: Against,
  isCompared: boolean,
) {
  const {value} = against;
  const isKnown = isCompared && pace !== undefined && comparedPace(pace, value) !== null;
  const earlierPeriod = value === 'usual' ? period : comparedPeriod(period, value, calendar);
  const earlier = useQuery({
    ...spendingQueryOptions(today, {...choice, period: earlierPeriod.query}),
    enabled: isKnown && value !== 'usual',
  });
  const summary = useQuery({
    ...summaryQuery(today, choice),
    enabled: isKnown && value === 'usual',
  });
  const read = value === 'usual' ? summary : earlier;
  const answer = read.data?.baseCurrency === pace?.baseCurrency ? read.data : undefined;
  const {incomeByThrough, spendingByThrough} = summary.data?.baseline ?? {};
  const usual =
    incomeByThrough == null || spendingByThrough == null
      ? null
      : {income: toCents(incomeByThrough), spending: toCents(spendingByThrough)};
  const reading =
    pace &&
    flowDays(pace, {
      flow,
      against: value,
      today,
      earlier: isKnown && answer && value !== 'usual' ? earlier.data : undefined,
      usual: isKnown && answer && value === 'usual' ? usual : null,
    });
  const failure = useHeldFailure(read, {scope: `${round} ${flow} ${value}`});
  const waits = isKnown && answer === undefined;
  return {reading, waits, failure: waits ? failure : undefined};
}

export function FlowReading({flow, ...figures}: ReadingProps & {flow: Flow}) {
  const {period, choice, pace, notes, failure, fallbackCurrency, pickedDay, isRoomKnown} = figures;
  const {accounts} = choice;
  const view = VIEWS[flow];
  const against = flowAgainst(figures);
  const through = pace?.scope.through;
  const isPart = through != null && (period.isRunning || through < period.end);
  const isLeftOver = flow === 'left-over';
  const isUnfinished = isLeftOver && (period.isRunning || isPart);
  const {
    reading,
    waits,
    failure: earlierFailure,
  } = useFlowDays(flow, figures, against, !isUnfinished);
  const currency = pace?.baseCurrency ?? null;
  const asked = earlierFailure ? 'failed' : 'waiting';
  const isSentenceKnown = useSettledOnce(
    reading !== undefined && (!waits || earlierFailure !== undefined),
  );

  const labelOf = (picked: ReadingDay | null) => {
    if (isLeftOver && picked) return nameUntil('Left over', period, picked.date);
    if (picked) return `Income, to ${dayLabel(picked.date)}`;
    if (isLeftOver && period.isRunning) return through ? `To ${dayLabel(through)}` : '';
    return isPart ? nameUntil(view.name, period, through) : view.name;
  };

  const deltaOf = (day: ReadingDay | undefined): ReactNode => {
    if (!pace || !reading || !isSentenceKnown) return <DeltaBone />;
    if (!day || !reading.counted) return `No data for ${period.name} yet`;
    if (!day.known) {
      const days = missingOn(pace.scope.missingDays, day.date);
      if (days.length > 0)
        return <CoverNote missingDays={days} on={day.date} names={notes.names} />;
      return `No data for ${longDayLabel(day.date)}`;
    }
    if (isUnfinished && through) {
      const covered = {
        missingDays: pace.scope.missingDays,
        newAccounts: joinedInside(pace.scope),
        names: notes.names,
      };
      return period.isRunning ? (
        <UnfinishedNote text={comparedOnceEnded(period)} {...covered} />
      ) : (
        <CoverNote {...covered} />
      );
    }
    const isOnlyTheTotal =
      against.value === 'usual' && reading.comparison === 'compared' && day !== reading.counted;
    const settled = isOnlyTheTotal ? 'only-the-total' : undefined;
    return (
      <Comparison
        moreIsGood
        uncompared={(waits ? asked : settled) ?? uncomparedIn(reading.comparison, pace.scope)}
        compared={day.compared}
        through={day.through}
        newAccounts={newAccountsOf(pace, against.value)}
        currency={currency}
        names={notes.names}
        against={against}
        usualBy={usualByOf(period, against, day.date)}
        wholePeriod={reading.comparedWhole}
      />
    );
  };

  return (
    <PeriodReading
      view={flow}
      part={PART}
      period={period}
      reading={reading}
      currency={currency}
      fallbackCurrency={fallbackCurrency}
      pickedDay={pickedDay}
      isRoomKnown={isRoomKnown}
      pageStep={7}
      nothing={figures.nothing}
      linksOf={({date}) => flowLinks(view.flows, pace!, date, accounts)}
      words={{
        ...view.words,
        compared: against.name,
        ...reportLineRoom(figures.calendar),
        table: {
          title: 'Day by day',
          caption: view.caption,
          columns: {
            only: view.column,
            through: totalColumn(period),
            compared: against.value === 'usual' ? undefined : `${against.title} by then`,
          },
        },
      }}
      failed={failure && <FailedLoad title={view.failed} failure={failure} />}
      above={(picked) => (
        <ReadingLabel note={<UncountedNote figures={figures} part={PART} />}>
          {labelOf(picked)}
        </ReadingLabel>
      )}
      figuresAtRest={
        isLeftOver && period.isRunning && pace && <LeftOverSoFar pace={pace} chosen={accounts} />
      }
      figureRoom={<LeftOverRoom {...figures} />}
      reasonRoom={missingRateRooms(figures).map(noTotal)}
      delta={(day) => (
        <EarlierDelta
          figures={figures}
          failure={day?.known ? earlierFailure : undefined}
          data-testid={`${flow}-delta`}
        >
          {deltaOf(day)}
        </EarlierDelta>
      )}
    />
  );
}
