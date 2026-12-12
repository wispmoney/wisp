import {LoadErrorState} from '@/components/shared/state-message';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {ChartTable} from '@/features/dashboard/components/chart-table';
import {TextBone} from '@/features/dashboard/components/loading';
import {signed, wholeCents} from '@/features/dashboard/utils/format';
import {balanceDays} from '@/features/home/utils/balance-day';
import {cn} from '@/utils/cn';

import {useBalanceOverYear} from '../api/use-balance-over-year';
import {formatDay} from '../utils/spending-period';

const DAY = 'd MMM yyyy';

/** The combined balance at the end of a month with its change over the 12 months before. */
export function BalanceFigure({month, today}: {month: string; today: string}) {
  const {bankConnections} = useGetAllBankConnections();
  const known = bankConnections ? balanceDays(bankConnections) : null;
  const {balance, isError, error, refetch} = useBalanceOverYear(
    month,
    today,
    known?.newest ?? null,
  );
  if (isError)
    return (
      <LoadErrorState
        size='section'
        title="Couldn't load your balance"
        error={error}
        onRetry={refetch}
      />
    );
  const {latest, until, yearBefore, currency, points} = balance ?? {};
  // An older balance is carried forward, so it is dated by the day it was known for.
  const day = latest && known && known.oldest < latest.end ? known.oldest : latest?.end;
  const change = latest?.cents != null && yearBefore ? latest.cents - yearBefore.cents : null;
  return (
    <section
      aria-label='Balance'
      aria-busy={!balance || undefined}
      className='flex min-w-0 items-end gap-4'
    >
      <div data-testid='balance-figure' className='min-w-0'>
        <p className='text-body-small text-muted-foreground'>
          {day && day < today ? `Balance on ${formatDay(day, DAY)}` : 'Balance'}
        </p>
        <p className='mt-1 numeric text-xl leading-9 font-semibold tracking-tight'>
          {balance ? (
            wholeCents(latest?.cents ?? null, balance.currency)
          ) : (
            <TextBone className='w-[4em]' />
          )}
        </p>
        <p className='mt-1 min-h-[1lh] text-body-small text-muted-foreground'>
          {!balance && <TextBone className='w-[14em]' />}
          {change !== null && yearBefore && (
            <>
              <span className={change < 0 ? 'text-warning' : 'text-success'}>
                {signed(change, currency ?? null)}
              </span>{' '}
              {day && until && day < until
                ? `from ${formatDay(yearBefore.end, DAY)} to ${formatDay(until, DAY)}`
                : `since ${formatDay(yearBefore.end, DAY)}`}
            </>
          )}
        </p>
      </div>
      <span className='mb-1 h-10 w-24 shrink sm:w-32 @max-[15rem]:hidden'>
        {!balance && <BalanceLine points={[0, 1]} loading />}
        {points && points.length > 1 && <BalanceLine points={points.map(({cents}) => cents)} />}
      </span>
      {points && points.length > 1 && (
        <ChartTable
          caption='Balance at the end of each month'
          columns={['Day', 'Balance']}
          rows={points.map(({end, cents}) => ({
            key: end,
            cells: [formatDay(end, DAY), wholeCents(cents, currency ?? null)],
          }))}
        />
      )}
    </section>
  );
}

const WIDTH = 120;
const HEIGHT = 32;
/** Room for the line's stroke. */
const INSET = 2;

function BalanceLine({points, loading = false}: {points: number[]; loading?: boolean}) {
  const top = Math.max(...points);
  const bottom = Math.min(...points);
  const x = (index: number) => (index / (points.length - 1)) * WIDTH;
  const y = (cents: number) =>
    HEIGHT - INSET - ((cents - bottom) / Math.max(1, top - bottom)) * (HEIGHT - 2 * INSET);
  const last = points.length - 1;
  return (
    <span
      aria-hidden='true'
      data-testid={loading ? undefined : 'balance-line'}
      className={cn(
        'relative block size-full',
        loading && 'animate-pulse motion-reduce:animate-none',
      )}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio='none'
        className='block size-full overflow-visible'
      >
        <polyline
          points={points.map((cents, index) => `${x(index)},${y(cents)}`).join(' ')}
          fill='none'
          stroke={loading ? 'var(--color-muted)' : 'var(--color-chart-primary)'}
          strokeWidth='1.5'
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
        />
      </svg>
      {!loading && (
        <span
          className='absolute size-1.5 -translate-1/2 rounded-full bg-chart-primary'
          style={{left: '100%', top: `${(y(points[last]) / HEIGHT) * 100}%`}}
        />
      )}
    </span>
  );
}
