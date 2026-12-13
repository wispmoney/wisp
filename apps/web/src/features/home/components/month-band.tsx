import type {BankConnection, SpendingPace} from '@wisp/contracts';
import type {ReactNode} from 'react';

import {LoadErrorState} from '@/components/shared/state-message';
import {shortDate} from '@/features/accounts/utils/account-freshness';
import {groupAccounts} from '@/features/accounts/utils/account-groups';
import {LoadingLabel} from '@/features/dashboard/components/loading';
import {wholeCents} from '@/features/dashboard/utils/format';
import {formatWholeMoney, toCents} from '@/features/dashboard/utils/money';
import {formatMonth} from '@/features/dashboard/utils/month';
import {isNotableAgainst} from '@/features/insights/utils/spending-changes';
import {useBankSync} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';

import {balanceDays} from '../utils/balance-day';
import {dueUntil} from '../utils/due-soon';
import {BandFigure} from './band-figure';
import {PaceLine, PaceLineLoading} from './pace-line';

/**
 * From `lg` the band stays under the pinned title while the page scrolls, with the title's hairline below it. A window
 * under 40rem tall pins the title alone, to leave room for the rows.
 */
const PINNED_BAND =
  '-mx-(--page-inset) -mt-4 -mb-4 border-b border-transparent bg-background px-(--page-inset) pt-4 pb-4 transition-colors duration-200 motion-reduce:transition-none lg:[@media(min-height:40rem)]:sticky lg:[@media(min-height:40rem)]:top-12 lg:[@media(min-height:40rem)]:z-10 lg:[@media(min-height:40rem)]:[:has([data-stuck])~*_&]:border-border';

/** Leaves the hairline to the band where both are pinned. */
export const ABOVE_PINNED_BAND =
  'lg:[@media(min-height:40rem)]:[:has(+*_[data-pinned-band])>*>&]:border-transparent!';

export type Failure = {error: unknown; retry: () => unknown};

/** The month's headline: spent against usual, the line of its days, and the balance with what is due soon. */
export function MonthBand({
  today,
  now,
  pace,
  paceFailure,
  hasLine,
  connections,
  connectionsFailure,
  due,
}: {
  today: string;
  now: number;
  pace: SpendingPace | undefined;
  paceFailure: Failure | undefined;
  /** Whether to keep room for the line while the month loads. */
  hasLine: boolean;
  connections: BankConnection[] | undefined;
  connectionsFailure: Failure | undefined;
  /** Late bills and those due soon, in the main currency, in cents; null when they could not be read. */
  due: {cents: number; currency: string | null; otherCurrencies: boolean} | null | undefined;
}) {
  return (
    <section aria-label='This month' data-pinned-band className={cn('@container', PINNED_BAND)}>
      <div className='flex flex-wrap items-end justify-between gap-x-4 gap-y-5 @xl:grid @xl:grid-cols-[auto_minmax(8rem,1fr)_auto] @xl:items-center @xl:gap-x-8'>
        {!pace && paceFailure ? (
          <div className='min-w-0 grow @xl:col-span-2'>
            <LoadErrorState
              size='section'
              title="Couldn't load this month's spending"
              error={paceFailure.error}
              onRetry={paceFailure.retry}
            />
          </div>
        ) : (
          <>
            <Spent month={today.slice(0, 7)} now={now} pace={pace} />
            <Line pace={pace} kept={hasLine} />
          </>
        )}
        {!connections && connectionsFailure ? (
          <div className='min-w-0'>
            <LoadErrorState
              size='section'
              title="Couldn't load your balance"
              error={connectionsFailure.error}
              onRetry={connectionsFailure.retry}
            />
          </div>
        ) : (
          <Balance today={today} now={now} connections={connections} due={due} />
        )}
      </div>
    </section>
  );
}

function Line({pace, kept}: {pace: SpendingPace | undefined; kept: boolean}) {
  const line = pace ? <PaceLine pace={pace} /> : kept && <PaceLineLoading />;
  return <div className='@max-xl:order-last @max-xl:w-full @max-xl:empty:hidden'>{line}</div>;
}

function Spent({month, now, pace}: {month: string; now: number; pace: SpendingPace | undefined}) {
  return (
    <>
      <BandFigure
        testId='pace'
        to='/insights'
        label={`Spent in ${formatMonth(month, 'MMMM')}`}
        figure={pace && wholeCents(toCents(pace.spending), pace.baseCurrency)}
        note={pace && spentNote(pace, now)}
      />
      {!pace && <LoadingLabel>Loading this month&apos;s spending</LoadingLabel>}
    </>
  );
}

function spentNote(pace: SpendingPace, now: number): ReactNode {
  if (!pace.lastCoveredDay) return 'No data yet';
  const upTo = shortDate(pace.lastCoveredDay, now);
  if (pace.daily.length === 0) return `Your data ends on ${upTo}`;
  if (!pace.usual) return `Up to ${upTo}`;
  const difference = toCents(pace.spending) - toCents(pace.usual.byLastCoveredDay);
  if (!isNotableAgainst(difference, toCents(pace.usual.month)))
    return (
      <>
        About the same as usual<span className='max-sm:sr-only'> by {upTo}</span>
      </>
    );
  const more = difference > 0;
  return (
    <>
      <span className={more ? 'text-warning' : 'text-success'}>
        {wholeCents(Math.abs(difference), pace.baseCurrency)} {more ? 'more' : 'less'}
      </span>{' '}
      than usual<span className='max-sm:sr-only'> by {upTo}</span>
    </>
  );
}

function Balance({
  today,
  now,
  connections,
  due,
}: Pick<Parameters<typeof MonthBand>[0], 'today' | 'now' | 'connections' | 'due'>) {
  const bankSync = useBankSync();
  const total = connections && groupAccounts(connections, now, bankSync).total;
  const day = connections && balanceDays(connections)?.oldest;
  return (
    <BandFigure
      testId='balance'
      to='/accounts'
      size='secondary'
      label={total && day && day < today ? `Balance on ${shortDate(day, now)}` : 'Balance'}
      figure={connections && (total ? formatWholeMoney(total.amount, total.currency) : '—')}
      note={due ? dueNote(due, dueUntil(today), now) : due}
    />
  );
}

function dueNote(
  {
    cents,
    currency,
    otherCurrencies,
  }: {cents: number; currency: string | null; otherCurrencies: boolean},
  until: string,
  now: number,
) {
  const by = shortDate(until, now);
  if (cents > 0) return `${formatWholeMoney(cents / 100, currency)} due by ${by}`;
  return otherCurrencies && currency ? `Nothing due in ${currency} by ${by}` : 'Nothing due soon';
}
