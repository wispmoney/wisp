import type {ReportScope, ScopedSpendingPace} from '@wisp/contracts';
import {TrendingDown, TrendingUp} from 'lucide-react';
import {type ReactNode, useMemo} from 'react';

import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';
import {longDayLabel} from '@/utils/day-labels';
import {areAmountsHidden, unlessHidden} from '@/utils/hidden-amounts';
import {centsMoney} from '@/utils/money';

import {type Against, usualByOf} from '../utils/against';
import {differenceWords} from '../utils/difference-words';
import type {ReadingDay} from '../utils/reading-days';
import {type MissingRuns, joinedInside, missingOn} from '../utils/scope-notes';
import {LONGEST_RANGE_IN_A_YEAR} from '../utils/shown-period';
import {
  ROOM_CENTS,
  type SpendingDays,
  comparedPace,
  isNotableAgainst,
  newAccountsOf,
  spendingDays,
} from '../utils/spending-days';
import {type Uncompared, uncomparedIn} from '../utils/uncompared';
import {CoverNote} from './cover-note';

export type AccountStarts = ReportScope['newAccounts'];
type Names = (id: string) => string;

export const DELTA =
  '-mt-1 flex min-h-control flex-wrap content-start items-baseline justify-between gap-x-4 pt-line-in-control font-text text-delta text-ink-quiet tabular-nums wide:-mt-2 wide:justify-start';

const LONGEST_DAY_LABEL = '28 Nov';

type DeltaRoomProps = {
  today: string;
  room: ScopedSpendingPace[];
  missingRooms: MissingRuns[];
  startedAccounts: AccountStarts;
  currency: string;
  names: Names;
  against: Against;
  isBalance?: boolean;
};

export const DeltaBone = ({isBalance = false}: {isBalance?: boolean}) => (
  <>
    <WordBone className='w-44' />
    {!isBalance && <WordBone className='w-26' />}
  </>
);

export function DeltaRoom({
  today,
  room,
  missingRooms,
  startedAccounts,
  currency,
  names,
  against,
  isBalance = false,
  children,
  ...data
}: DeltaRoomProps & {children?: ReactNode; 'data-testid'?: string}) {
  const newAccounts = distinct([
    ...startedAccounts,
    ...room.flatMap((of) => newAccountsOf(of, against.value)),
  ]);
  const {value} = against;
  const counted = useMemo(
    () =>
      room.flatMap((of) => {
        const {counted, comparison} = spendingDays(of, {against: value, today});
        return counted ? [{...counted, uncompared: uncomparedIn(comparison, of.scope)}] : [];
      }),
    [room, value, today],
  );
  const upTo = (cents: number): Compared => ({compared: cents, through: 2 * cents});
  const tooLittle: Compared = {compared: null, through: 0, uncompared: 'too-little-history'};
  const startedThen = distinct(room.flatMap(({scope}) => joinedInside(scope)));
  const uncomparedRooms = missingRooms
    .flatMap((missingDays) => [{missingDays}, {missingDays, newAccounts: startedThen}])
    .map((uncompared): Compared => ({compared: null, through: 0, uncompared}));
  const roomNamed = (name: string, title = name) => ({
    ...against,
    name,
    title,
    choice: against.choiceRoom?.(name),
  });
  const ofPeriod = roomNamed(against.name, against.title);
  const ofRange = roomNamed(LONGEST_RANGE_IN_A_YEAR);
  const widest = [
    ...[upTo(ROOM_CENTS), tooLittle, ...counted, ...uncomparedRooms].map((one) => ({
      ...one,
      against: ofPeriod,
    })),
    ...[upTo(ROOM_CENTS), tooLittle].map((one) => ({...one, against: ofRange})),
    ...(value === 'usual' && !isBalance
      ? [upTo(ROOM_CENTS), ...counted].map((one) => ({
          ...one,
          against: ofPeriod,
          usualBy: LONGEST_DAY_LABEL,
        }))
      : []),
  ];
  return (
    <HoldRoom
      room={[
        ...widest.map((one, i) => (
          <div key={i} className={DELTA}>
            <Comparison isDrawn {...one} {...{isBalance, newAccounts, currency, names}} />
          </div>
        )),
        ...distinctRuns([
          ...missingRooms.flat(),
          ...room.flatMap((of) => of.scope.missingDays),
        ]).map(([key, run]) => (
          <div key={key} className={DELTA}>
            <CoverNote missingDays={[run]} names={names} />
          </div>
        )),
      ]}
    >
      <p {...data} className={DELTA}>
        {children}
      </p>
    </HoldRoom>
  );
}

type SpendingDeltaProps = DeltaRoomProps & {
  pace: ScopedSpendingPace | undefined;
  reading: SpendingDays | undefined;
  day: ReadingDay | undefined;
  isRunning: boolean;
};

export function SpendingDelta({pace, reading, day, isRunning, ...room}: SpendingDeltaProps) {
  const {against, names} = room;
  const words = () => {
    if (!pace || !reading) return <DeltaBone />;
    if (!day || !reading.counted) return null;
    if (!day.known) {
      const days = missingOn(pace.scope.missingDays, day.date);
      if (days.length > 0) return <CoverNote missingDays={days} on={day.date} names={names} />;
      return `No data for ${longDayLabel(day.date)}`;
    }
    return (
      <Comparison
        uncompared={uncomparedIn(reading.comparison, pace.scope)}
        compared={day.compared}
        through={day.through}
        newAccounts={newAccountsOf(pace, against.value)}
        currency={pace.baseCurrency}
        isDrawn
        names={names}
        against={against}
        usualBy={usualByOf({isRunning}, against, day.date)}
        wholePeriod={(comparedPace(pace, 'usual') ?? comparedPace(pace, against.value))?.whole}
      />
    );
  };
  return (
    <DeltaRoom data-testid='spending-delta' {...room}>
      {words()}
    </DeltaRoom>
  );
}

const distinctRuns = (runs: MissingRuns) => [
  ...new Map(runs.map((run) => [Object.values(run).join(' '), run])),
];

const distinct = (accounts: AccountStarts) => [
  ...new Map(accounts.map((account) => [account.bankAccountId, account])).values(),
];

type Compared = Pick<ReadingDay, 'compared' | 'through'> & {uncompared?: Uncompared};

const SENTENCES = {
  waiting: 'Compared with',
  failed: 'Not compared with',
  'only-the-total': 'Only the total is compared with',
  'too-little-history': 'Not enough history to compare with',
  'no-balance': 'No balance known for',
} as const;

function wordsAround(why: Uncompared, names: Names): {before: string; after?: ReactNode} {
  if (typeof why === 'string') return {before: SENTENCES[why]};
  if ('missingRate' in why) return {before: SENTENCES.failed, after: why.missingRate};
  return {
    before: SENTENCES.failed,
    after: <CoverNote names={names} {...why} />,
  };
}

export const StartNote = ({
  newAccounts,
  names,
  isBelowChoice = false,
}: {
  newAccounts: AccountStarts;
  names: Names;
  isBelowChoice?: boolean;
}) =>
  newAccounts.length > 0 && (
    <span
      className={cn(
        'basis-full wrap-anywhere',
        isBelowChoice &&
          newAccounts.length > 1 &&
          '[--hit-shift:var(--spacing-below-press)] [&_button]:z-1',
      )}
    >
      <CoverNote newAccounts={newAccounts} names={names} />
    </span>
  );

export function Comparison({
  uncompared,
  compared,
  through,
  newAccounts,
  currency,
  names,
  against: {name, title, choice, roundsSmallChanges = false},
  usualBy,
  wholePeriod,
  isDrawn = false,
  moreIsGood = false,
  isBalance = false,
}: Compared & {
  newAccounts: AccountStarts;
  currency: string | null;
  names: Names;
  against: Against;
  usualBy?: string;
  wholePeriod?: number;
  isDrawn?: boolean;
  moreIsGood?: boolean;
  isBalance?: boolean;
}) {
  const other = choice ?? name;
  const heading = usualBy ? `${title} by ${usualBy}` : title;
  const isUnsettled =
    uncompared === 'waiting' ||
    (uncompared === 'failed' && !isBalance) ||
    uncompared === 'only-the-total';
  const saysOwnAccounts = typeof uncompared === 'object' && 'missingDays' in uncompared;
  const joined = !isUnsettled && !saysOwnAccounts && (
    <StartNote newAccounts={newAccounts} names={names} isBelowChoice={choice !== undefined} />
  );
  const isCompared = !uncompared && compared !== null && through !== null && currency !== null;
  const isSmall =
    isCompared &&
    roundsSmallChanges &&
    wholePeriod !== undefined &&
    !isNotableAgainst(through - compared, wholePeriod);
  const told = isCompared
    ? differenceWords({through, compared}, currency, {isSmall})
    : {difference: 0, words: '', joint: ''};
  const {difference} = told;
  const more = difference > 0;
  const Trend = more ? TrendingUp : TrendingDown;
  const {before, after = null} = isCompared
    ? {before: `${told.joint}${isBalance ? ' on' : ''}`}
    : wordsAround(uncompared ?? 'too-little-history', names);
  return (
    <>
      <span
        className={cn(
          isCompared && 'inline-flex max-w-full flex-wrap items-baseline gap-x-1',
          difference !== 0 && (more === moreIsGood ? 'text-positive' : 'text-negative'),
        )}
      >
        {isCompared && (
          <span className='inline-flex min-w-0 items-baseline gap-1 [--figure-beside:--spacing(5)]'>
            {difference !== 0 && (
              <Trend aria-hidden className='size-3.75 shrink-0 self-center icon-stroke' />
            )}
            <b className='min-w-0 font-semibold'>
              <MoneyWords size='delta'>{told.words}</MoneyWords>
            </b>
          </span>
        )}{' '}
        <span className='text-ink-quiet'>
          {before} {other}
        </span>
      </span>{' '}
      {after && <span className='wrap-anywhere'>{after}</span>}
      {isCompared && !isBalance && (isDrawn || !areAmountsHidden()) && (
        <span
          className={cn(
            'inline-flex items-baseline gap-1.5',
            usualBy && 'basis-full @usual-beside:basis-auto',
          )}
        >
          {isDrawn && (
            <i aria-hidden className='w-4.25 self-center border-t-2 border-dashed border-usual' />
          )}
          <span>
            <MoneyWords size='delta'>
              {unlessHidden(`${heading} ${centsMoney(compared, currency)}`, heading)}
            </MoneyWords>
          </span>
        </span>
      )}
      {!isBalance && uncompared === 'waiting' && <WordBone className='w-26' />} {joined}
    </>
  );
}
