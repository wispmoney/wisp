import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import {useEffect, useEffectEvent, useMemo, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns, PageFrame, UnderTitleRow} from '@/components/core/page-columns';
import {SidePlace} from '@/components/core/side-place';
import {useWide} from '@/components/core/use-wide';
import {LoneMessage, MessageAbove} from '@/components/shared/lone-message';
import {Outline} from '@/components/shared/outline';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {type ConnectResult, useAddData} from '@/features/add-data/use-add-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {AllHiddenMessage} from '@/features/banking/components/all-hidden-message';
import {
  FirstFetchFailedMessage,
  SaysFirstFetchFailed,
} from '@/features/banking/components/first-fetch-failed';
import {
  FirstFetchMessage,
  SaysFirstFetchLate,
} from '@/features/banking/components/first-fetch-message';
import {accountCoverage, banksInNeed} from '@/features/banking/utils/account-freshness';
import {groupAccounts, importedBesideSync} from '@/features/banking/utils/account-groups';
import type {BalanceRange} from '@/features/banking/utils/balance-range';
import {isConnectedBank, newestSyncedConnection} from '@/features/banking/utils/bank-sync-status';
import {failedFirstFetch, hasAnswered} from '@/features/banking/utils/first-fetch';
import {isMessageAlone, withoutCurrency} from '@/features/banking/utils/page-state';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {
  asksForCurrency,
  useCurrencyAnswer,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {CurrencyNote} from '@/features/reporting-currency/components/currency-note';
import {
  RecalculatingTotals,
  ReportingCurrencySetup,
} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useCurrencyNote} from '@/features/reporting-currency/hooks/use-currency-note';
import {useChangePage} from '@/hooks/use-change-page';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useKnownSize} from '@/hooks/use-known-size';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {usePickedDay} from '@/hooks/use-picked-day';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {withoutOpener} from '@/hooks/use-shown-entry';
import {entryKey} from '@/utils/page-scroller';

import {joinCandidatesQueryOptions, useJoinCandidates} from '../api/use-join-candidates';
import {useJoinReview} from '../hooks/use-join-review';
import {useJoinedInto} from '../hooks/use-joined-into';
import {useOpenedAccount} from '../hooks/use-opened-account';
import {ownerBanks} from '../utils/account-labels';
import {accountMix} from '../utils/account-mix';
import {shownAccounts} from '../utils/missing-total';
import {MoneyMix, MoneyMixBones} from './account-mix';
import {AccountsBones, AccountsList} from './accounts-list';
import {AccountsTitle} from './accounts-title';
import {AccountDetails} from './details/account-details';
import {JoinQuestion} from './join-question';

type AccountsPageProps = {
  search: {
    result?: ConnectResult;
    accountId?: string;
    join?: string;
    range?: Exclude<BalanceRange, '1y'>;
    day?: string;
  };
};

export function AccountsPage(props: AccountsPageProps) {
  return (
    <WaitingPage name='Accounts'>
      <Accounts {...props} />
    </WaitingPage>
  );
}

function Accounts({search}: AccountsPageProps) {
  const {result, accountId, join: joinFor, day} = search;
  const range: BalanceRange = search.range ?? '1y';
  const navigate = useNavigate({from: '/accounts/'});
  const changePage = useChangePage<'/accounts/'>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const {bankConnections, ...query} = useGetAllBankConnections();
  const failure = useHeldFailure({...query, data: bankConnections});
  const isError = failure !== undefined;
  const isPending = !bankConnections && !isError;
  const imports = useBankImports();
  const importOn = imports.state === 'on';
  const addData = useAddData();
  const now = useNow();
  const today = useLocalDate();
  const coverage = useQuery(dataCoverageQueryOptions(today));
  const awaitsCoverage = useIsInTime(coverage.isLoading ? today : null) && coverage.isLoading;
  const wide = useWide();
  const {connectReturned, bankSync} = addData;
  const [holdsImportRoom] = useState(!addData.isImportOff);
  const connections = useMemo(() => bankConnections ?? [], [bankConnections]);
  const pairs = useJoinCandidates(bankSync);
  const candidates = useMemo(() => pairs ?? [], [pairs]);
  const {review, leaveReview, reviewOpener} = useJoinReview(joinFor);
  const askToJoin = useEffectEvent(review);

  const handled = useRef<typeof result>(undefined);
  useEffect(() => {
    // React: StrictMode runs effects twice in development.
    if (handled.current === result) return;
    handled.current = result;
    if (!result) return;

    void navigate({
      search: (prev) => ({...prev, result: undefined}),
      replace: true,
    }).then(() => {
      if (!bankSync) return;
      const entry = entryKey(router.state.location);
      const isHere = () => entryKey(router.state.location) === entry;
      const tell = () => connectReturned(result, entry);
      if (result === 'connected')
        void Promise.all([
          queryClient.fetchQuery({...joinCandidatesQueryOptions, staleTime: 0}),
          queryClient.fetchQuery({...bankConnectionsQueryOptions, staleTime: 0}),
        ])
          .then(([open, latest]) => {
            const newest = newestSyncedConnection(latest);
            if (
              isHere() &&
              newest &&
              open.some(({syncedConnectionId}) => syncedConnectionId === newest.id)
            )
              void askToJoin(newest.id);
            else tell();
          })
          .catch(tell);
      else tell();
    });
  }, [bankSync, connectReturned, navigate, queryClient, result, router]);

  const entries = connections.flatMap((connection) =>
    connection.bankAccounts.map((account) => ({account, connection})),
  );
  const currency = useCurrencyAnswer();
  const currencyNote = useCurrencyNote();
  const isRead = !isPending && !isError;
  const {groups, hidden, total: sum} = groupAccounts(connections, now, bankSync);
  const total = isRead ? sum : null;
  const isBlank = isRead && groups.length === 0 && hidden.length === 0;
  const hasReceived = entries.some(
    ({account, connection}) => hasAnswered(connection) || account.currentBalanceAmount !== null,
  );
  const state = usePageState({
    ...currency,
    now,
    hasData: isRead ? hasReceived : undefined,
  });
  const waits = isPending || (isRead && state.is === 'unread');
  const recalculating = state.is === 'recalculating';
  const isFirstFetch = state.is === 'firstFetch';
  const failed = connections.filter((one) => isConnectedBank(one) && failedFirstFetch(one));
  const isFailureNamed =
    failed.length > 0 && ['data', 'bankFailed'].includes(withoutCurrency(state).is);
  const isLate = state.is === 'firstFetch' && state.isLate;
  const isSaidByBanks = bankSync && (isLate || state.is === 'bankFailed');
  const isMainMessage =
    !waits && (isMessageAlone(state) || (isBlank && !isFirstFetch)) && !isSaidByBanks;
  const isAlone = isMainMessage && isBlank;
  const isOutline = isFirstFetch && (waits || !isLate);
  const isAsking = Boolean(currency.settings && asksForCurrency(currency.settings));
  usePageContent(
    isRead &&
      !waits &&
      (!isMainMessage || isAsking) &&
      !isAlone &&
      !isOutline &&
      !isLate &&
      !recalculating,
  );
  const bankFailure = isFailureNamed && !bankSync && (
    <FirstFetchFailedMessage page='accounts' connections={failed} now={now} />
  );
  const message = () => {
    if (waits || isSaidByBanks) return undefined;
    if (state.is === 'firstFetch')
      return <FirstFetchMessage page='accounts' connections={state.connections} now={now} />;
    if (state.is === 'bankFailed') return bankFailure;
    if (state.is === 'allHidden') return <AllHiddenMessage page='accounts' />;
    if (isBlank && isFailureNamed) return bankFailure;
    if (isBlank || state.is === 'nothing') return <AddFirstData page='accounts' />;
    if (recalculating) return <RecalculatingTotals currency={state.currency} />;
    if (isAsking) return <ReportingCurrencySetup />;
    return currencyNote && <CurrencyNote {...currencyNote} />;
  };
  const joinedInto = useJoinedInto(accountId, connections);
  const shownId = joinedInto === null ? undefined : (joinedInto ?? accountId);
  const entry = shownId ? entries.find(({account}) => account.id === shownId) : undefined;
  const panelOpen = !!shownId && !isPending && !isError;
  const [totalFigure, pastTotal] = useScrolledAbove(48);
  const {openAccount, closeAccount, returnFocus} = useOpenedAccount(search, joinedInto);
  const [detailsHost, setDetailsHost] = useState<HTMLDivElement | null>(null);
  const [alreadyOpen] = useState(!router.state.resolvedLocation);
  const pickedDay = usePickedDay(day);
  const onRange = (next: BalanceRange) =>
    void changePage({
      search: (prev) => ({...prev, range: next === '1y' ? undefined : next, day: undefined}),
      state: withoutOpener,
      replace: true,
      resetScroll: false,
    });

  const isMixRead = isRead && !waits && !isOutline && !recalculating && !isAsking;
  const mix = isMixRead ? accountMix(shownAccounts(connections)) : null;
  const mixRows = mix ? mix.counted.length + mix.left.length : 0;
  const mixSize = useKnownSize('accountMix', isMixRead ? mixRows : undefined);
  const sharesSize = useKnownSize('accountShares', mix ? Number(mix.hasShares) : undefined);
  const moneyMix = () => {
    if (waits)
      return mixSize !== 0 && <MoneyMixBones count={mixSize ?? 2} hasShares={sharesSize !== 0} />;
    return mix && <MoneyMix mix={mix} onOpen={(id) => openAccount(id, 'mix')} />;
  };

  const besideList = wide && moneyMix();

  const line = {range, onRange, pickedDay};

  const joinConnection = connections.find(({id}) => id === joinFor);
  const joinCandidates = bankSync
    ? candidates.filter(({syncedConnectionId}) => syncedConnectionId === joinFor)
    : [];
  const joinOpen = joinConnection !== undefined && joinCandidates.length > 0;
  const sideLabel = () => {
    if (joinOpen) return 'Joining accounts';
    return panelOpen ? 'Account details' : undefined;
  };
  const title = (
    <AccountsTitle
      attention={banksInNeed(connections, now, bankSync)}
      total={total}
      showTotal={pastTotal}
    />
  );
  const list = () => {
    if (failure) return <FailedLoad size='page' title="Couldn't load accounts" failure={failure} />;
    if (isOutline)
      return (
        <Outline>
          <AccountsBones {...line} />
        </Outline>
      );
    return (
      <AccountsList
        isAsking={isAsking}
        recalculating={recalculating}
        bankFailure={state.is !== 'bankFailed' && bankFailure}
        hasNothingYet={!hasReceived}
        connections={connections}
        isPending={waits}
        awaitsCoverage={awaitsCoverage}
        coveredFrom={(account) => accountCoverage(coverage, account).coveredFrom}
        coveredThrough={(account) => accountCoverage(coverage, account).coveredThrough}
        bankSync={bankSync}
        now={now}
        openId={panelOpen ? shownId : undefined}
        onOpen={openAccount}
        onImport={importOn ? addData.openImport : undefined}
        holdsImportRoom={holdsImportRoom}
        candidates={bankSync ? candidates : []}
        onReview={(connectionId) => void review(connectionId)}
        line={line}
        totalRef={totalFigure}
        mix={!wide && !addData.awaitsImportAnswer && moneyMix()}
      />
    );
  };

  return (
    <>
      <PageFrame className='mb-6' phoneRow={!wide && title}>
        <PageColumns
          main={
            <UnderTitleRow title={title}>
              {isMainMessage ? (
                <LoneMessage>{message()}</LoneMessage>
              ) : (
                <MessageAbove>{message()}</MessageAbove>
              )}
              {isFailureNamed && bankSync && <SaysFirstFetchFailed connections={failed} />}
              {isLate && bankSync && <SaysFirstFetchLate connections={state.connections} />}
              {!isAlone && list()}
            </UnderTitleRow>
          }
          side={
            wide &&
            (panelOpen || joinOpen || besideList) && (
              <SidePlace
                list={besideList}
                panel={{ref: setDetailsHost, isOpen: panelOpen || joinOpen}}
              />
            )
          }
          sideLabel={sideLabel()}
        />
      </PageFrame>
      <AccountDetails
        accountId={panelOpen ? shownId : undefined}
        entry={entry}
        panel={detailsHost}
        alreadyOpen={alreadyOpen}
        returnTo={() => {
          returnFocus();
          return false;
        }}
        onClose={closeAccount}
        banks={ownerBanks(connections)}
        coverage={entry && accountCoverage(coverage, entry.account)}
        besideSync={!!entry && importedBesideSync(entry.account, connections)}
        imports={imports}
        bankSync={bankSync}
        now={now}
        onImport={addData.openImport}
        onOpenImport={(summary, event) => addData.showImport({kind: 'summary', summary}, event)}
      />
      <JoinQuestion
        connection={joinConnection}
        candidates={joinCandidates}
        connections={connections}
        panel={detailsHost}
        opener={() => reviewOpener(joinConnection?.bankAccounts.map(({id}) => id) ?? [])}
        onClose={leaveReview}
      />
    </>
  );
}
