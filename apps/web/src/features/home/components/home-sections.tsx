import type {BankConnection} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {PageSection, SectionSkeleton} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {useLatestTransactions, useSpendingPace, useStandsOut} from '../api/use-home-reads';
import {useNeeds} from '../api/use-needs';
import {dueRowCount, dueSoon, dueTotal} from '../utils/due-soon';
import {paceLine} from '../utils/pace-line';
import {latestRows, readSectionCounts, rememberSectionCounts} from '../utils/section-counts';
import {ComingUp} from './coming-up';
import {AllTransactionsLink, LatestTransactions} from './latest-transactions';
import {type Failure, MonthBand} from './month-band';
import {NeedsYou} from './needs-you';
import {StandsOut} from './stands-out';

export function HomeSections({
  connections,
  failure,
  currency,
  known,
  band,
}: {
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  currency: string | null | undefined;
  known: boolean;
  band?: ReactNode;
}) {
  const today = useLocalDate();
  const now = useNow();
  const [counts] = useState(readSectionCounts);
  const accepted = useFiguresCurrencyAccepted();

  const paceRead = useSpendingPace(today);
  const recurring = useGetRecurringSeries(today, {refresh: true});
  const standsOutRead = useStandsOut(today, {enabled: !band});
  const latest = useLatestTransactions();
  const {
    needs,
    failure: needsFailure,
    remindersFailure,
  } = useNeeds({
    connections,
    connectionsFailed: failure !== undefined,
    now,
  });

  const pace =
    known && paceRead.data && accepted(paceRead.data.baseCurrency) ? paceRead.data : undefined;
  const standsOut =
    known && standsOutRead.data && accepted(standsOutRead.data.baseCurrency)
      ? standsOutRead.data
      : undefined;
  const standsOutRows = band
    ? 0
    : (standsOut?.items.length ?? (standsOutRead.isError ? 1 : counts.standsOut));
  const due = recurring.data && dueSoon(recurring.data, today);
  const dueRows = due && dueRowCount(due);
  const mainCurrency = currency === undefined ? pace?.baseCurrency : currency;
  const rows = latestRows({
    standsOut: standsOutRows,
    due: dueRows ?? (recurring.isError ? 1 : counts.due),
  });
  const transactions = latest.data?.transactions.slice(0, rows);

  const line = pace && Number(paceLine(pace) !== null);
  const latestCount = transactions?.length;
  useEffect(() => {
    if (line !== undefined) rememberSectionCounts({line});
  }, [line]);
  useEffect(() => {
    if (dueRows !== undefined) rememberSectionCounts({due: dueRows});
  }, [dueRows]);
  useEffect(() => {
    if (latestCount !== undefined) rememberSectionCounts({latest: latestCount});
  }, [latestCount]);

  const dueNote = () => {
    if (!due) return recurring.isError ? null : undefined;
    if (!known || mainCurrency === undefined) return undefined;
    const items = [...due.late, ...due.coming];
    return {
      cents: dueTotal(items, mainCurrency),
      currency: mainCurrency,
      otherCurrencies: items.some(({series}) => series.direction === 'EXPENSE'),
    };
  };

  return (
    <>
      {band ?? (
        <MonthBand
          today={today}
          now={now}
          pace={pace}
          paceFailure={failureOf(paceRead)}
          hasLine={counts.line > 0}
          connections={known ? connections : undefined}
          connectionsFailure={failure}
          due={dueNote()}
        />
      )}
      <Section
        title='Needs you'
        failedTitle="Couldn't load what needs you"
        loaded={needs}
        failure={needsFailure}
        count={counts.needs}
        height={counts.needsHeight}
      >
        {(needs) => <NeedsYou needs={needs} remindersFailure={remindersFailure} />}
      </Section>
      {!band && (
        <Section
          title='Stands out this month'
          failedTitle="Couldn't load what stands out"
          loaded={standsOut}
          failure={failureOf(standsOutRead)}
          count={counts.standsOut}
          height={counts.standsOutHeight}
          marks
        >
          {(standsOut) => <StandsOut standsOut={standsOut} now={now} />}
        </Section>
      )}
      <Section
        title='Coming up'
        failedTitle="Couldn't load what's coming up"
        loaded={due}
        failure={failureOf(recurring)}
        count={counts.due}
      >
        {(due) => <ComingUp late={due.late.length} coming={due.coming} today={today} />}
      </Section>
      <Section
        title='Latest transactions'
        failedTitle="Couldn't load your latest transactions"
        loaded={transactions}
        failure={failureOf(latest)}
        count={Math.min(rows, counts.latest)}
        aside={<AllTransactionsLink />}
      >
        {(transactions) => <LatestTransactions transactions={transactions} />}
      </Section>
    </>
  );
}

const failureOf = (read: {
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}): Failure | undefined =>
  read.isError ? {error: read.error, retry: () => read.refetch()} : undefined;

function Section<T>({
  title,
  failedTitle,
  loaded,
  failure,
  count,
  height,
  marks,
  aside,
  children,
}: {
  title: string;
  failedTitle: string;
  loaded: T | undefined;
  failure: Failure | undefined;
  count: number;
  height?: number;
  marks?: boolean;
  aside?: ReactNode;
  children: (loaded: T) => ReactNode;
}) {
  if (loaded !== undefined) return children(loaded);
  if (failure)
    return (
      <PageSection title={title}>
        <LoadErrorState
          size='section'
          className='pt-2'
          title={failedTitle}
          error={failure.error}
          onRetry={failure.retry}
        />
      </PageSection>
    );
  return <SectionSkeleton {...{title, count, height, marks, aside}} />;
}
