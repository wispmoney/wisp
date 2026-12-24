import {useQuery} from '@tanstack/react-query';
import type {BankConnection} from '@wisp/contracts';
import {Fragment, type ReactNode, useEffect, useMemo, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {useAccountNames} from '@/features/banking/api/use-account-names';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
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
import {useFocusOpener} from '../use-home-opener';
import {dueRowCount, dueSoon} from '../utils/due-soon';
import type {HomeSearch} from '../utils/home-search';
import {latestRows, readSectionCounts, rememberSectionCounts} from '../utils/section-counts';
import {type HomeSectionKey, useSectionLayout} from '../utils/section-layout';
import {ArrangeHome} from './arrange-home';
import {BalanceColumn} from './balance-summary';
import {ComingUp} from './coming-up';
import {FailedSection, LoadingSection} from './home-section';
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

  const root = useRef<HTMLDivElement>(null);
  useFocusOpener(root, search);
  const standsOutFailure = useHeldFailure(standsOutRead, !standsOutRead.data);
  const comingFailure = useHeldFailure(recurring, !recurring.data);
  const latestFailure = useHeldFailure(latest, !latest.data);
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
  const awaited = useAwaitedBanks({
    today,
    coverage: coverage.data,
    scope: recurring.data?.scope,
  });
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
    : (standsOut?.items.length ?? (standsOutFailure ? 1 : counts.standsOut));
  const due = recurring.data && dueSoon(recurring.data, today);
  const dueRows = due && dueRowCount(due);
  const rows = latestRows({
    standsOut: standsOutRows,
    due: dueRows ?? (comingFailure ? 1 : counts.due),
  });
  const transactions = latest.data?.transactions.slice(0, rows);

  const latestCount = transactions?.length;
  const wide = useWide();
  const balanceFailed = !wide && failure !== undefined && !connections;
  const accountNames = useAccountNames();
  const names = (id: string) => accountNames.get(id) ?? 'An account';
  useEffect(() => {
    if (latestCount !== undefined) rememberSectionCounts({latest: latestCount});
  }, [latestCount]);

  const sections: Record<HomeSectionKey, ReactNode> = {
    needs: (
      <Section
        part='needs'
        failedTitle="Couldn't load what needs you"
        loaded={needs}
        failure={needsFailure}
        count={counts.needs}
        height={counts.needsRoom}
      >
        {(needs) => <NeedsYou needs={needs} remindersFailure={remindersFailure} />}
      </Section>
    ),
    standsOut: !band && (
      <Section
        part='standsOut'
        failedTitle="Couldn't load what stands out"
        loaded={standsOut}
        failure={standsOutFailure}
        count={counts.standsOut}
        height={counts.standsOutRoom}
      >
        {(standsOut) => <StandsOut standsOut={standsOut} now={now} />}
      </Section>
    ),
    coming: (
      <Section
        part='coming'
        failedTitle="Couldn't load what's coming up"
        loaded={due}
        failure={comingFailure}
        count={counts.due}
        height={counts.dueRoom}
      >
        {(due) => (
          <ComingUp late={due.late.length} coming={due.coming} today={today} awaited={awaited} />
        )}
      </Section>
    ),
    latest: (
      <Section
        part='latest'
        failedTitle="Couldn't load your latest transactions"
        loaded={transactions}
        failure={latestFailure}
        count={Math.min(rows, counts.latest)}
        action={<AllTransactionsLink />}
      >
        {(transactions) => <LatestTransactions transactions={transactions} today={today} />}
      </Section>
    ),
  };

  return (
    <PageColumns
      main={
        <HomeStack
          ref={root}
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

function Section<T>({
  part,
  failedTitle,
  loaded,
  failure,
  count,
  height,
  action,
  children,
}: {
  part: HomeSectionKey;
  failedTitle: string;
  loaded: T | undefined;
  failure: Failure | undefined;
  count: number;
  height?: number;
  action?: ReactNode;
  children: (loaded: T) => ReactNode;
}) {
  if (loaded !== undefined) return children(loaded);
  if (failure) return <FailedSection part={part} title={failedTitle} failure={failure} />;
  return <LoadingSection {...{part, count, height, action}} />;
}
