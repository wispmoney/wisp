import {useQuery} from '@tanstack/react-query';
import type {ReactNode} from 'react';

import {InlineAction} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {spendingQueryOptions} from '@/features/banking/api/use-spending-reading';
import {PeriodReading, type ReadingWords} from '@/features/banking/components/period-reading';
import {Comparison, DELTA, DeltaBone} from '@/features/banking/components/spending-comparison';
import type {Against} from '@/features/banking/utils/against';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {comparedPeriod} from '@/features/banking/utils/shown-period';
import {comparedPace, flowLinks, newAccountsOf} from '@/features/banking/utils/spending-days';
import {dayLabel, longDayLabel} from '@/utils/day-labels';
import {toCents} from '@/utils/money';

import {summaryQuery} from '../api/report-reads';
import {type Flow, flowDays} from '../utils/flow-days';
import {LeftOverSoFar} from './in-and-out';
import {comparedOnceEnded, flowAgainst} from './report-against';
import {PART, ReadingLabel, type ReadingProps, ReportDelta} from './report-frame';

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
    },
    caption: 'Left over by day, with links to its transactions',
    column: 'Left over',
  },
};

type EarlierRead = {isLoading: boolean; retry: (() => unknown) | undefined};

function useFlowDays(
  flow: Flow,
  {today, calendar, period, choice, pace}: ReadingProps,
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
  const usualOf = () => {
    if (incomeByThrough == null) return null;
    if (flow === 'income') return toCents(incomeByThrough);
    return spendingByThrough == null ? null : toCents(incomeByThrough) - toCents(spendingByThrough);
  };
  const reading =
    pace &&
    flowDays(pace, {
      flow,
      against: value,
      today,
      earlier: isKnown && answer && value !== 'usual' ? earlier.data : undefined,
      usual: isKnown && answer && value === 'usual' ? usualOf() : null,
    });
  const waits = isKnown && answer === undefined;
  const state: EarlierRead = {
    isLoading: waits && !read.isError,
    retry: waits && read.isError ? read.refetch : undefined,
  };
  return {reading, earlier: state};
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
  const {reading, earlier} = useFlowDays(flow, figures, against, !isUnfinished);
  const currency = pace?.baseCurrency ?? null;

  const labelOf = (picked: ReadingDay | null) => {
    if (isLeftOver && picked) return `Left over so far, to ${dayLabel(picked.date)}`;
    if (picked) return `Income, to ${dayLabel(picked.date)}`;
    if (isLeftOver && period.isRunning) return through ? `To ${dayLabel(through)}` : '';
    return isPart ? `${view.name} so far, to ${dayLabel(through)}` : view.name;
  };

  const deltaOf = (day: ReadingDay | undefined): ReactNode => {
    if (!pace || !reading) return <DeltaBone />;
    if (!day || !reading.counted) return `No data for ${period.name} yet`;
    if (!day.known) return `No data for ${longDayLabel(day.date)}`;
    if (isLeftOver && period.isRunning) return comparedOnceEnded(period);
    if (isUnfinished && through) return `Your data ends on ${longDayLabel(through)}`;
    const other = against.choice ?? against.name;
    if (earlier.isLoading) return <DeltaBone />;
    if (earlier.retry)
      return (
        <span>
          {"Couldn't compare with "}
          {other}
          <InlineAction onClick={() => void earlier.retry?.()}>Try again</InlineAction>
        </span>
      );
    if (against.value === 'usual' && reading.comparison === 'compared' && day !== reading.counted)
      return <span>Only the total is compared with {other}</span>;
    const whole = comparedPace(pace, 'usual') ?? comparedPace(pace, against.value);
    return (
      <Comparison
        moreIsGood
        comparison={reading.comparison}
        compared={day.compared}
        through={day.through}
        missingDays={pace.scope.missingDays}
        newAccounts={newAccountsOf(pace, against.value)}
        currency={currency}
        names={notes.names}
        against={against}
        wholePeriod={whole?.whole}
      />
    );
  };

  return (
    <PeriodReading
      view={flow}
      part={PART}
      reading={reading}
      currency={currency}
      fallbackCurrency={fallbackCurrency}
      pickedDay={pickedDay}
      isRoomKnown={isRoomKnown}
      pageStep={7}
      linksOf={({date}) => flowLinks(view.flows, pace!, date, accounts)}
      words={{
        ...view.words,
        compared: against.name,
        table: {
          title: 'Day by day',
          caption: view.caption,
          columns: {
            only: view.column,
            through: 'Total so far',
            compared: against.value === 'usual' ? undefined : `${against.title} by then`,
          },
        },
      }}
      failed={failure && <FailedLoad showsCode title={view.failed} failure={failure} />}
      above={(picked) => (
        <ReadingLabel pace={pace} accounts={accounts}>
          {labelOf(picked)}
        </ReadingLabel>
      )}
      figuresAtRest={
        isLeftOver && period.isRunning && pace && <LeftOverSoFar pace={pace} chosen={accounts} />
      }
      delta={(day) => (
        <ReportDelta figures={figures}>
          <p data-testid={`${flow}-delta`} className={DELTA}>
            {deltaOf(day)}
          </p>
        </ReportDelta>
      )}
    />
  );
}
