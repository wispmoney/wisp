import type {BankConnection} from '@wisp/contracts';
import {Fragment, type ReactNode, useEffect, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns} from '@/components/core/page-columns';
import {useWide} from '@/components/core/use-wide';
import {LoadingTogether} from '@/components/shared/list-section';
import {usePageContent} from '@/components/shared/page-status';
import {useAwaitedBanks} from '@/features/banking/api/use-awaited-banks';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {useSpendingNotes} from '@/features/banking/api/use-spending-notes';
import {useSpendingReading} from '@/features/banking/api/use-spending-reading';
import {hiddenKeys} from '@/features/banking/utils/hidden-series';
import {
  useFiguresCurrencyAccepted,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {type Failure, type Read, useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {useFocusOpener} from '@/hooks/use-opener';

import {useLatestTransactions, useStandsOut} from '../api/use-home-reads';
import {useNeeds} from '../api/use-needs';
import {useFirstVisit} from '../hooks/use-first-visit';
import {dueRowCount, dueSoon} from '../utils/due-soon';
import type {HomeSearch} from '../utils/home-search';
import {
  hasSectionCounts,
  latestRows,
  readSectionCounts,
  rememberSectionCounts,
} from '../utils/section-counts';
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
  connectionsRead,
  failure,
  known,
  band,
  search,
  mayBeEmpty,
}: {
  connections: BankConnection[] | undefined;
  connectionsRead: Read;
  failure: Failure | undefined;
  known: boolean;
  band?: ReactNode;
  search: HomeSearch;
  mayBeEmpty: boolean;
}) {
  const today = useLocalDate();
  const [layout, setLayout] = useSectionLayout();
  const now = useNow();
  const onScreen = layout.order.filter(
    (key) => !layout.hidden.includes(key) && !(key === 'standsOut' && band),
  );
  const hasBand = band !== undefined;
  const [earlier, setEarlier] = useState(() => ({hasBand, counts: readSectionCounts()}));
  if (earlier.hasBand !== hasBand) setEarlier({hasBand, counts: readSectionCounts()});
  const counts = hasSectionCounts(onScreen) ? readSectionCounts() : earlier.counts;
  const reporting = useReportingCurrency();
  const {data: settings} = reporting;
  const accepted = useFiguresCurrencyAccepted();
  const isVisitInTime = useIsInTime('visit');

  const period = search.period ? {interval: 'month' as const, period: search.period} : undefined;
  const scope = {accounts: search.accounts, period};
  const reading = useSpendingReading(today, scope);
  const recurring = useGetRecurringSeries(today, {refresh: true});
  const standsOutRead = useStandsOut(today, {enabled: !band});
  const latest = useLatestTransactions();
  const isEmptyKnown = !mayBeEmpty || Boolean(latest.data?.total);
  const isBelieved = (hasData: boolean) => hasData || isEmptyKnown;
  const {
    needs,
    failure: needsFailure,
    remindersFailure,
  } = useNeeds({
    connections,
    connectionsRead,
    connectionsFailed: failure !== undefined && !connections,
    now,
  });

  useFocusOpener();
  const comingFailure = useHeldFailure(recurring);
  const latestFailure = useHeldFailure(latest);
  const all = useSpendingReading(today, {accounts: undefined, period});
  const {coverage, pace, hasNotes, isRoomKnown, ...notes} = useSpendingNotes({
    today,
    scope,
    reading,
    all,
    isCurrencyKnown: known,
    isAccepted: ({lastCoveredDay, baseCurrency}) =>
      isBelieved(lastCoveredDay !== null) && accepted(baseCurrency),
    hadNotes: counts.hasNotes > 0,
    areNamesRead: connectionsRead.fetchStatus !== 'fetching',
    isInTime: isVisitInTime,
  });
  const awaited = useAwaitedBanks({
    today,
    coverage,
    scope: recurring.data?.scope,
  });
  const fallbackCurrency = reading.data?.baseCurrency ?? settings?.currency ?? 'EUR';
  const spendingFailure = useHeldFailure(reading, {
    scope: JSON.stringify([search.period, search.accounts]),
    section: {missing: !pace, reads: [reporting, all, coverage]},
  });
  const hidden = hiddenKeys(recurring.data);
  const standsOut =
    known &&
    standsOutRead.data &&
    isBelieved(standsOutRead.data.items.length > 0) &&
    accepted(standsOutRead.data.baseCurrency)
      ? {
          ...standsOutRead.data,
          items: standsOutRead.data.items.filter(
            (item) => !('series' in item) || !hidden.has(item.series.key),
          ),
        }
      : undefined;
  const standsOutFailure = useHeldFailure(standsOutRead, {
    section: {missing: !standsOut, reads: [reporting]},
  });
  const standsOutRows = band
    ? 0
    : (standsOut?.items.length ?? (standsOutFailure ? 1 : counts.standsOut));
  const dueRead = recurring.data && dueSoon(recurring.data, today);
  const due = dueRead && isBelieved(dueRowCount(dueRead) > 0) ? dueRead : undefined;
  const dueRows = due && dueRowCount(due);
  const rows = latestRows({
    standsOut: standsOutRows,
    due: dueRows ?? (comingFailure ? 1 : counts.due),
  });
  const transactions = isEmptyKnown ? latest.data?.transactions.slice(0, rows) : undefined;

  useEffect(() => {
    if (hasNotes !== undefined && !search.period)
      rememberSectionCounts({hasNotes: Number(hasNotes)});
  }, [hasNotes, search.period]);
  const latestCount = transactions?.length;
  const wide = useWide();
  const balanceFailed = !wide && failure !== undefined && !connections;
  const standsOutCount = standsOut?.items.length;
  const isRead = connections !== undefined;
  useEffect(() => {
    if (!isRead) return;
    if (latestCount !== undefined) rememberSectionCounts({latest: latestCount});
    if (standsOutCount !== undefined) rememberSectionCounts({standsOut: standsOutCount});
    if (dueRows !== undefined) rememberSectionCounts({due: dueRows});
  }, [isRead, latestCount, standsOutCount, dueRows]);

  const isAnswered: Record<HomeSectionKey, boolean> = {
    needs: Boolean(needs ?? needsFailure),
    standsOut: Boolean(standsOut ?? standsOutFailure),
    coming: Boolean(due ?? comingFailure),
    latest: Boolean(transactions ?? latestFailure),
  };
  const loaded = {needs, standsOut, coming: due, latest: transactions};
  usePageContent(!band && Boolean(pace) && onScreen.every((key) => loaded[key] !== undefined));
  const firstVisit = useFirstVisit({
    sections: onScreen,
    isRoomKnown: isRoomKnown || band !== undefined,
    isInTime: isVisitInTime,
    isFigureSettled: Boolean(pace ?? spendingFailure ?? band),
    isAnswered: (key) => isAnswered[key],
  });
  const rowsLoading: Record<HomeSectionKey, number> = {
    needs: hasSectionCounts(['needs']) ? counts.needs : 1,
    standsOut: counts.standsOut,
    coming: counts.due,
    latest: Math.min(rows, counts.latest),
  };

  const sections: Record<HomeSectionKey, ReactNode> = {
    needs: (
      <Section
        part='needs'
        failedTitle="Couldn't load what needs you"
        loaded={needs}
        failure={needsFailure}
        count={rowsLoading.needs}
        height={counts.needsRoom}
      >
        {(needs) => <NeedsYou needs={needs} remindersFailure={remindersFailure} />}
      </Section>
    ),
    standsOut: (
      <Section
        part='standsOut'
        failedTitle="Couldn't load what stands out"
        loaded={standsOut}
        failure={standsOutFailure}
        count={rowsLoading.standsOut}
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
        count={rowsLoading.coming}
        height={counts.dueRoom}
      >
        {(due) => (
          <ComingUp late={due.late.length} coming={due.coming} today={today} awaited={awaited.of} />
        )}
      </Section>
    ),
    latest: (
      <Section
        part='latest'
        failedTitle="Couldn't load your latest transactions"
        loaded={transactions}
        failure={latestFailure}
        count={rowsLoading.latest}
        height={counts.latestRoom}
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
          startsWithText={band !== undefined || (balanceFailed && !settings?.setupRequired)}
        >
          {balanceFailed && <FailedLoad title="Couldn't load your balance" failure={failure} />}
          {band ?? (
            <SpendingPanel
              today={today}
              search={search}
              pace={pace}
              fallbackCurrency={fallbackCurrency}
              failure={spendingFailure}
              isRoomKnown={isRoomKnown}
              {...notes}
            />
          )}
          {firstVisit.isTogether ? (
            <LoadingTogether
              label='Loading the rest of Home'
              counts={onScreen.map((key) => rowsLoading[key]).filter((count) => count > 0)}
            />
          ) : (
            onScreen.map((key) => <Fragment key={key}>{sections[key]}</Fragment>)
          )}
          {firstVisit.hasSettled && <ArrangeHome layout={layout} onChange={setLayout} />}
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
