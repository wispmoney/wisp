import {useQuery} from '@tanstack/react-query';
import type {BankConnection} from '@wisp/contracts';
import {Fragment, type ReactNode, useEffect, useMemo, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {PageSection, SectionSkeleton} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {reachableNotes, startedInWindow} from '@/features/banking/utils/scope-notes';
import {
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {type Failure, useHeldFailure} from '@/hooks/use-held-failure';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {FRESHNESS, useLatestTransactions, useStandsOut} from '../api/use-home-reads';
import {useNeeds} from '../api/use-needs';
import {useSpendingReading} from '../api/use-spending-reading';
import {dueRowCount, dueSoon} from '../utils/due-soon';
import type {HomeSearch} from '../utils/home-search';
import {latestRows, readSectionCounts, rememberSectionCounts} from '../utils/section-counts';
import {type HomeSectionKey, useSectionLayout} from '../utils/section-layout';
import {ArrangeHome} from './arrange-home';
import {BalanceColumn} from './balance-summary';
import {ComingUp} from './coming-up';
import {HomeStack} from './home-stack';
import {AllTransactionsLink, LatestTransactions} from './latest-transactions';
import {NeedsYou} from './needs-you';
import {SpendingPanel} from './spending-panel';
import {StandsOut} from './stands-out';

export function HomeSections({
  connections,
  failure,
  known,
  band,
  search,
}: {
  connections: BankConnection[] | undefined;
  failure: Failure | undefined;
  known: boolean;
  band?: ReactNode;
  search: HomeSearch;
}) {
  const today = useLocalDate();
  const [layout, setLayout] = useSectionLayout();
  const now = useNow();
  const [counts] = useState(readSectionCounts);
  const {data: settings} = useReportingCurrency();
  const accepted = useFiguresCurrencyAccepted();

  const reading = useSpendingReading(today, {accounts: search.accounts, period: search.period});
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

  const spendingFailure = useHeldFailure(
    reading,
    !reading.pace,
    JSON.stringify([search.period, search.accounts]),
  );
  const all = useSpendingReading(today, {accounts: undefined, period: search.period});
  const coverage = useQuery({...dataCoverageQueryOptions(today), ...FRESHNESS});
  const reachable = useMemo(
    () => (coverage.data ? reachableNotes(coverage.data.accounts, search.accounts, today) : []),
    [coverage.data, search.accounts, today],
  );
  const startedAccounts = useMemo(
    () => (coverage.data ? startedInWindow(coverage.data) : []),
    [coverage.data],
  );
  const fallbackCurrency = reading.shown?.baseCurrency ?? settings?.currency ?? 'EUR';
  const hasRoom = [all, coverage].every(({isPending, isPaused}) => !isPending || isPaused);
  const pace =
    known && hasRoom && reading.pace && accepted(reading.pace.baseCurrency)
      ? reading.pace
      : undefined;
  const standsOut =
    known && standsOutRead.data && accepted(standsOutRead.data.baseCurrency)
      ? standsOutRead.data
      : undefined;
  const standsOutRows = band
    ? 0
    : (standsOut?.items.length ?? (standsOutRead.isError ? 1 : counts.standsOut));
  const due = recurring.data && dueSoon(recurring.data, today);
  const dueRows = due && dueRowCount(due);
  const rows = latestRows({
    standsOut: standsOutRows,
    due: dueRows ?? (recurring.isError ? 1 : counts.due),
  });
  const transactions = latest.data?.transactions.slice(0, rows);

  const latestCount = transactions?.length;
  const wide = useWide();
  const balanceFailed = !wide && failure !== undefined && !connections;
  const accountNames = useAccountNames();
  const names = (id: string) => accountNames.get(id) ?? 'An account';
  useEffect(() => {
    if (dueRows !== undefined) rememberSectionCounts({due: dueRows});
  }, [dueRows]);
  useEffect(() => {
    if (latestCount !== undefined) rememberSectionCounts({latest: latestCount});
  }, [latestCount]);

  const sections: Record<HomeSectionKey, ReactNode> = {
    needs: (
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
    ),
    standsOut: !band && (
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
    ),
    coming: (
      <Section
        title='Coming up'
        failedTitle="Couldn't load what's coming up"
        loaded={due}
        failure={failureOf(recurring)}
        count={counts.due}
      >
        {(due) => <ComingUp late={due.late.length} coming={due.coming} today={today} />}
      </Section>
    ),
    latest: (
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
    ),
  };

  return (
    <PageColumns
      main={
        <HomeStack
          startsWithText={band !== undefined || (balanceFailed && !settings?.setupRequired)}
        >
          {balanceFailed && <FailedLoad title="Couldn't load your balance" failure={failure} />}
          {band ?? (
            <SpendingPanel
              today={today}
              search={search}
              pace={pace}
              shown={known ? reading.shown : undefined}
              unscoped={search.accounts && all.pace}
              reachable={reachable}
              startedAccounts={startedAccounts}
              fallbackCurrency={fallbackCurrency}
              failure={spendingFailure}
              names={names}
            />
          )}
          {layout.order
            .filter((key) => !layout.hidden.includes(key))
            .map((key) => (
              <Fragment key={key}>{sections[key]}</Fragment>
            ))}
          <ArrangeHome layout={layout} onChange={setLayout} />
        </HomeStack>
      }
      side={
        wide && (
          <BalanceColumn
            connections={known ? connections : undefined}
            failure={failure}
            now={now}
          />
        )
      }
    />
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
