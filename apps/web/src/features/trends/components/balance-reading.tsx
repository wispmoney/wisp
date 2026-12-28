import {FailedLoad} from '@/components/core/failed-load';
import {MissingDay} from '@/features/banking/components/missing-day';
import {PeriodReading} from '@/features/banking/components/period-reading';
import {Comparison, DeltaBone} from '@/features/banking/components/spending-comparison';
import {periodDrill} from '@/features/banking/utils/drill-links';
import {withoutRate} from '@/features/banking/utils/known-accounts';
import {POINT_TABLES, reportLineRoom, transactionsIn} from '@/features/banking/utils/line-room';
import {lacksRateFor, noTotal} from '@/features/banking/utils/missing-rates';
import type {ReadingDay} from '@/features/banking/utils/reading-days';
import {missingDayTitle, missingDaysNotes} from '@/features/banking/utils/scope-notes';
import type {Uncompared} from '@/features/banking/utils/uncompared';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {datedRangeLabel, dayLabel, longDayLabel} from '@/utils/day-labels';

import {useBalance, useBalanceOn} from '../api/report-reads';
import {useFirstDrawnWith} from '../hooks/use-first-drawn-with';
import {useSettledOnce} from '../hooks/use-settled-once';
import {type MissingOn, areOfOneMoment, balanceComparison} from '../utils/balance-comparison';
import {balanceDays, balanceInterval} from '../utils/balance-days';
import type {KnownBalance} from '../utils/known-balances';
import {missingRateRooms} from '../utils/missing-rate-rooms';
import {LeftOverRoom} from './in-and-out';
import {balanceAgainstOf} from './report-against';
import {EarlierDelta, PART, ReadingLabel, type ReadingProps} from './report-frame';

const FAILED = "Couldn't load your balance";

export function BalanceReading(figures: ReadingProps) {
  const {today, period, choice, round, fallbackCurrency, pickedDay} = figures;
  const {isRoomKnown, isTogether} = figures;
  const interval = balanceInterval(period);
  const {data: answer, read} = useBalance(today, choice, interval);
  const known = isTogether ? undefined : answer;
  const latest = known?.latest;
  const lastDay = period.end < today ? period.end : today;
  const against = balanceAgainstOf(figures, latest?.date ?? lastDay);
  const {data: asked, read: earlier} = useBalanceOn(today, choice, latest && against.day);

  const isOfOneMoment = areOfOneMoment(known, asked);
  const failure = useHeldFailure(
    {...read, data: isOfOneMoment ? known : undefined},
    {scope: round, section: {missing: false, reads: [earlier]}},
  );
  const earlierFailure = useHeldFailure(
    {...earlier, data: isOfOneMoment ? asked : undefined},
    {scope: `${round} ${against.day}`, section: {missing: false, reads: [read]}},
  );
  const comparisonOn = (picked?: string) =>
    balanceComparison(
      {answer: known, isRunning: read.fetchStatus === 'fetching', hasFailed: failure !== undefined},
      {
        answer: asked,
        isRunning: earlier.fetchStatus === 'fetching',
        hasFailed: earlierFailure !== undefined,
      },
      picked,
    );
  const comparison = comparisonOn(pickedDay.day);
  const atRest = comparisonOn();
  const isEarlierInTime = useFirstDrawnWith(
    `${round} ${against.day}`,
    known !== undefined,
    asked !== undefined,
  );
  const {names} = figures.notes;
  const listed =
    isEarlierInTime &&
    atRest.is === 'not-comparable' &&
    atRest.missing &&
    atRest.missing.days.length > 1
      ? atRest.missing
      : undefined;
  const isSentenceKnown = useSettledOnce(comparison.is !== 'loading');
  const wordsOf = ({days, on}: MissingOn) =>
    days.length > 1 ? missingDayTitle(days, on) : missingDaysNotes(days, names);
  const missingRate = (on: KnownBalance | undefined) =>
    lacksRateFor(
      withoutRate(on?.accounts ?? []).flatMap(({id}) => figures.currencies.get(id) ?? []),
    );
  const uncompared = (): Uncompared | undefined => {
    if (comparison.is === 'loading') return 'waiting';
    if (comparison.is === 'failed') return 'failed';
    if (comparison.is !== 'not-comparable') return undefined;
    const {missing, lacksRate, isUnknown} = comparison;
    if (missing)
      return {
        missingDays:
          listed && missing.days.length > 1 ? (
            <MissingDay {...missing} names={names} />
          ) : (
            wordsOf(missing)
          ),
      };
    if (isUnknown) return 'no-balance';
    return lacksRate && {missingRate: missingRate(lacksRate)};
  };
  const failures = {
    current: {failure, failedTitle: FAILED},
    earlier: {failure: earlierFailure},
  };
  const compared = comparison.is === 'known' ? comparison.cents : null;
  const reading = known && balanceDays(known, period, {compared, today});
  const currency = known?.baseCurrency ?? null;
  const nameOf =
    interval === 'day' ? dayLabel : (date: string) => datedRangeLabel(date, date, today);

  const labelOf = (picked: ReadingDay | null) => {
    const day = picked?.date ?? latest?.date;
    return day && day < today ? `Balance on ${nameOf(day)}` : 'Balance';
  };

  const noTotalOn = (date: string) =>
    noTotal(missingRate(known?.days.find((day) => day.date === date)));
  const lacksEveryRate =
    reading?.counted?.lacksRate === true && reading.days.every(({through}) => through === null);

  const words = (day: ReadingDay | undefined) => {
    if (!reading || !isSentenceKnown) return <DeltaBone />;
    if (!latest || !day) return `No balance for ${period.name} yet`;
    if (day.lacksRate) return null;
    if (day.through === null) return `No balance known for ${longDayLabel(day.date)}`;
    return (
      <Comparison
        moreIsGood
        joins='on'
        uncompared={uncompared()}
        compared={day.compared}
        through={day.through}
        newAccounts={[]}
        currency={currency}
        names={names}
        against={against}
      />
    );
  };

  return (
    <PeriodReading
      view='balance'
      part={PART}
      period={period}
      reading={reading}
      currency={currency}
      fallbackCurrency={fallbackCurrency}
      pickedDay={pickedDay}
      isRoomKnown={isRoomKnown}
      zero='when-near'
      pageStep={interval === 'day' ? 7 : undefined}
      isDated={interval !== 'day'}
      nameOf={nameOf}
      linksOf={({from, date}) => ({
        only: {...periodDrill(from ?? date, date), bankAccountIds: known?.scope.bankAccountIds},
      })}
      words={{
        chart: `Balance at the end of the ${interval}`,
        spoken: (amount) => `balance ${amount}`,
        compared: against.name,
        only: transactionsIn(today),
        ...reportLineRoom(figures.calendar),
        table: {
          title: POINT_TABLES[interval === 'day' || interval === 'week' ? interval : 'month'],
          caption: `Balance at the end of each ${interval}`,
          columns: {through: 'Balance'},
          noData: 'Not known',
        },
      }}
      failed={!known && !isTogether && failure && <FailedLoad title={FAILED} failure={failure} />}
      above={(picked) => <ReadingLabel>{labelOf(picked)}</ReadingLabel>}
      figureRoom={<LeftOverRoom {...figures} />}
      reasonRoom={missingRateRooms(figures).map(noTotal)}
      hasNoChart={lacksEveryRate}
      inFigurePlace={(day) => day.lacksRate && noTotalOn(day.date)}
      delta={(day) => (
        <EarlierDelta
          figures={figures}
          {...(comparison.is === 'failed' && day?.through != null && failures[comparison.request])}
          listed={listed && {missingDays: <MissingDay {...listed} names={names} live={false} />}}
          data-testid='balance-delta'
        >
          {words(day)}
        </EarlierDelta>
      )}
    />
  );
}
