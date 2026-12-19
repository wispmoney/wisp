import type {BankConnection} from '@wisp/contracts';
import {Fragment, type ReactNode, useEffect, useState} from 'react';

import {useWide} from '@/components/core/use-wide';
import {PageSection, SectionSkeleton} from '@/components/shared/page-section';
import {LoadErrorState} from '@/components/shared/state-message';
import {useGetRecurringSeries} from '@/features/banking/api/use-get-recurring-series';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';

import {useHeldFailure} from '../api/use-held-failure';
import {useLatestTransactions, useStandsOut} from '../api/use-home-reads';
import {useNeeds} from '../api/use-needs';
import {useSpendingReading} from '../api/use-spending-reading';
import {dueRowCount, dueSoon} from '../utils/due-soon';
import type {HomeSearch} from '../utils/home-search';
import {latestRows, readSectionCounts, rememberSectionCounts} from '../utils/section-counts';
import {type HomeSectionKey, useSectionLayout} from '../utils/section-layout';
import {ArrangeHome} from './arrange-home';
import {BalanceColumn} from './balance-summary';
import {ComingUp} from './coming-up';
import {AllTransactionsLink, LatestTransactions} from './latest-transactions';
import {type Failure, LoadFailed} from './load-failed';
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
  const [layout, setLayout] = useSectionLayout(
    useCurrentAccount({skipFetch: true}).currentAccount?.id,
  );
  const now = useNow();
  const [counts] = useState(readSectionCounts);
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
  const pace =
    known && reading.pace && accepted(reading.pace.baseCurrency) ? reading.pace : undefined;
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
  const names = (id: string) => {
    const account = connections
      ?.flatMap(({bankAccounts}) => bankAccounts)
      .find((entry) => entry.id === id);
    return account ? accountName(account) : 'An account';
  };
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
    <div className='wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-split-side),1fr)] wide:gap-home-gap wide:pt-9'>
      <div className='flex min-w-0 flex-col gap-8'>
        {!wide && failure && !connections && (
          <LoadFailed title="Couldn't load your balance" failure={failure} />
        )}
        {band ?? (
          <SpendingPanel
            today={today}
            search={search}
            pace={pace}
            shown={known ? reading.shown : undefined}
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
      </div>
      <aside className='max-wide:hidden wide:sticky wide:top-6 wide:self-start wide:border-l wide:border-rule wide:pl-home-gap'>
        <BalanceColumn connections={known ? connections : undefined} failure={failure} now={now} />
      </aside>
    </div>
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
