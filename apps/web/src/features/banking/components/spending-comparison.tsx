import type {ReportScope, ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {TrendingDown, TrendingUp} from 'lucide-react';

import {MoneyWords} from '@/components/core/figure';
import {HoldRoom} from '@/components/core/hold-room';
import {WordBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';
import {longDayLabel} from '@/utils/day-labels';
import {centsMoney} from '@/utils/money';

import type {Against} from '../utils/against';
import {missingDaysNote, newAccountNote} from '../utils/scope-notes';
import {LONGEST_RANGE_IN_A_YEAR} from '../utils/shown-period';
import {
  type SpendingDay,
  type SpendingDays,
  comparedCents,
  comparedPace,
  isNotableAgainst,
  ninesOver,
  spendingDays,
} from '../utils/spending-days';

export type NewAccounts = ReportScope['newAccounts'];
type Names = (id: string) => string;

const DELTA =
  '-mt-1 flex min-h-control flex-wrap items-center justify-between gap-x-4 font-text text-delta text-ink-quiet tabular-nums wide:-mt-2 wide:justify-start';

type SpendingDeltaProps = {
  today: string;
  pace: ScopedSpendingPace | undefined;
  room: ScopedSpendingPace[];
  startedAccounts: NewAccounts;
  reading: SpendingDays | undefined;
  day: SpendingDay | undefined;
  currency: string;
  names: Names;
  against: Against;
  noData: string;
};

export function SpendingDelta({
  today,
  pace,
  room,
  startedAccounts,
  reading,
  day,
  currency,
  names,
  against,
  noData,
}: SpendingDeltaProps) {
  const newAccounts = distinct([
    ...startedAccounts,
    ...room.flatMap((of) => newAccountsOf(of, against.value)),
  ]);
  const nines = ninesOver(comparedCents(room));
  const counted = room.flatMap((of) => {
    const {counted, comparison} = spendingDays(of, {against: against.value, today});
    return counted ? [{comparison, ...counted, missingDays: of.scope.missingDays}] : [];
  });
  const upTo = (cents: number): Compared => ({
    comparison: 'compared',
    compared: cents,
    through: 2 * cents,
    missingDays: [],
  });
  const tooLittle: Compared = {...upTo(0), comparison: 'too-little-history', compared: null};
  const roomNamed = (name: string, title = name) => ({
    ...against,
    name,
    title,
    choice: against.choiceRoom?.(name),
  });
  const ofPeriod = roomNamed(against.name, against.title);
  const ofRange = roomNamed(LONGEST_RANGE_IN_A_YEAR);
  const widest = [
    ...[upTo(nines), tooLittle, ...counted].map((one) => ({...one, against: ofPeriod})),
    ...[upTo(ninesOver([])), tooLittle].map((one) => ({...one, against: ofRange})),
  ];
  const words = () => {
    if (!pace || !reading)
      return (
        <>
          <WordBone className='w-44' />
          <WordBone className='w-26' />
        </>
      );
    if (!day || !reading.counted) return noData;
    if (!day.known) return `No data for ${longDayLabel(day.date)}`;
    return (
      <Comparison
        comparison={reading.comparison}
        compared={day.compared}
        through={day.through}
        missingDays={pace.scope.missingDays}
        newAccounts={newAccountsOf(pace, against.value)}
        currency={pace.baseCurrency}
        names={names}
        against={against}
        wholePeriod={(comparedPace(pace, 'usual') ?? comparedPace(pace, against.value))?.whole}
      />
    );
  };
  return (
    <HoldRoom
      room={widest.map((one, i) => (
        <div key={i} className={DELTA}>
          <Comparison {...one} {...{newAccounts, currency, names}} />
        </div>
      ))}
    >
      <p data-testid='spending-delta' className={DELTA}>
        {words()}
      </p>
    </HoldRoom>
  );
}

function newAccountsOf(pace: ScopedSpendingPace, against: SpendingComparison) {
  const {start, scope} = pace;
  const compareFrom = [start, ...(comparedPace(pace, against)?.starts ?? [])].sort()[0];
  return scope.newAccounts.filter(({coveredFrom}) => coveredFrom >= compareFrom);
}

const distinct = (accounts: NewAccounts) => [
  ...new Map(accounts.map((account) => [account.bankAccountId, account])).values(),
];

type Compared = Pick<SpendingDays, 'comparison'> &
  Pick<SpendingDay, 'compared' | 'through'> &
  Pick<ReportScope, 'missingDays'>;

function Comparison({
  comparison,
  compared,
  through,
  missingDays,
  newAccounts,
  currency,
  names,
  against: {name, title, choice, roundsSmallChanges = false},
  wholePeriod,
}: Compared & {
  newAccounts: NewAccounts;
  currency: string | null;
  names: Names;
  against: Against;
  wholePeriod?: number;
}) {
  const other = choice ?? name;
  const joined = newAccounts.length > 0 && (
    <span className='basis-full'>
      {newAccounts.map((account) => newAccountNote(account, names)).join('. ')}
    </span>
  );
  if (comparison === 'missing-days') {
    const missing = missingDays.map((run) => missingDaysNote(run, names)).join('. ');
    return (
      <>
        <span>
          Not compared with {name}. {missing}
        </span>{' '}
        {joined}
      </>
    );
  }
  if (comparison !== 'compared' || compared === null || through === null || !currency)
    return (
      <>
        <span>Not enough history to compare with {other}</span> {joined}
      </>
    );
  const exact = through - compared;
  const isSmall =
    roundsSmallChanges && wholePeriod !== undefined && !isNotableAgainst(exact, wholePeriod);
  const difference = isSmall ? 0 : exact;
  const same = exact === 0 ? 'Same' : 'About the same';
  const more = difference > 0;
  const Trend = more ? TrendingUp : TrendingDown;
  return (
    <>
      <span
        className={cn(
          'inline-flex max-w-full flex-wrap items-center gap-x-1',
          difference !== 0 && (more ? 'text-negative' : 'text-positive'),
        )}
      >
        <span className='inline-flex min-w-0 items-center gap-1 [--figure-beside:--spacing(5)]'>
          {difference !== 0 && <Trend aria-hidden className='size-3.75 shrink-0 icon-stroke' />}
          <b className='min-w-0 font-semibold'>
            <MoneyWords size='delta'>
              {difference === 0
                ? same
                : `${centsMoney(Math.abs(difference), currency)} ${more ? 'more' : 'less'}`}
            </MoneyWords>
          </b>
        </span>{' '}
        <span className='text-ink-quiet'>
          {difference === 0 ? 'as' : 'than'} {other}
        </span>
      </span>{' '}
      <span className='inline-flex items-center gap-1.5'>
        <i aria-hidden className='w-4.25 border-t-2 border-dashed border-usual' />
        <span>
          <MoneyWords size='delta'>{`${title} ${centsMoney(compared, currency)}`}</MoneyWords>
        </span>
      </span>{' '}
      {joined}
    </>
  );
}
