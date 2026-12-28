import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import {useEffect, useMemo, useRef, useState} from 'react';

import {PageFrame} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {DetailsRail} from '@/components/shared/details-rail';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {LoadingBar} from '@/components/shared/loading-bar';
import {LoneMessage} from '@/components/shared/lone-message';
import {MessagePlace} from '@/components/shared/message-place';
import {Outline} from '@/components/shared/outline';
import {usePageContent} from '@/components/shared/page-status';
import {WaitingPage} from '@/components/shared/waiting-message';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {AddFirstData} from '@/features/add-data/components/add-first-data';
import {type ConnectResult, useAddData} from '@/features/add-data/use-add-data';
import {usePageState} from '@/features/add-data/use-page-state';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {FirstFetchFailedMessage} from '@/features/banking/components/first-fetch-failed';
import {FirstFetchMessage} from '@/features/banking/components/first-fetch-message';
import {attentionCount, coveredThroughOf} from '@/features/banking/utils/account-freshness';
import {groupAccounts, importedBesideSync} from '@/features/banking/utils/account-groups';
import {isConnectedBank, isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {failedFirstFetch, isArriving} from '@/features/banking/utils/first-fetch';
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
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useHasRail} from '@/hooks/use-has-rail';
import {useIsInTime} from '@/hooks/use-is-in-time';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {usePickedDay} from '@/hooks/use-picked-day';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {entryKey, keepInPlace, keepRowInView} from '@/utils/page-scroller';
import {savedDataStatus} from '@/utils/query-status';

import {joinCandidatesQueryOptions, useJoinCandidates} from '../api/use-join-candidates';
import {ownerBanks} from '../utils/account-labels';
import type {BalanceRange} from '../utils/balance-range';
import {JoinDialog} from './account-join-dialog';
import {AccountPanel, type AccountPanelProps} from './account-panel';
import {AccountsBones, AccountsHeader, AccountsList} from './accounts-list';

const accountRowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="account-row-${CSS.escape(id)}"]`);

type AccountsPageProps = {
  search: {result?: ConnectResult; accountId?: string; range?: BalanceRange; day?: string};
};

export function AccountsPage(props: AccountsPageProps) {
  return (
    <WaitingPage name='Accounts'>
      <Accounts {...props} />
    </WaitingPage>
  );
}

function Accounts({search: {result, accountId, range = '1y', day}}: AccountsPageProps) {
  const navigate = useNavigate({from: '/accounts/'});
  const router = useRouter();
  const queryClient = useQueryClient();
  const {bankConnections, ...query} = useGetAllBankConnections();
  const {isPending, isError} = savedDataStatus({...query, data: bankConnections});
  const imports = useBankImports();
  const importOn = imports.state === 'on';
  const addData = useAddData();
  const now = useNow();
  const today = useLocalDate();
  const {data: coverage, isLoading: isCoverageLoading} = useQuery(dataCoverageQueryOptions(today));
  const awaitsCoverage = useIsInTime(isCoverageLoading ? today : null) && isCoverageLoading;
  const hasRail = useHasRail();
  const {connectReturned, bankSync} = addData;
  const connections = useMemo(() => bankConnections ?? [], [bankConnections]);
  const pairs = useJoinCandidates(bankSync);
  const candidates = useMemo(() => pairs ?? [], [pairs]);
  const [joinFor, setJoinFor] = useState<string | null>(null);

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
            const newest = latest
              .filter((connection) => !isFileConnection(connection))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            if (
              isHere() &&
              newest &&
              open.some(({syncedConnectionId}) => syncedConnectionId === newest.id)
            )
              setJoinFor(newest.id);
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
  const isAwaited =
    connections.some(isArriving) &&
    entries.every(
      ({account, connection}) => isArriving(connection) && account.currentBalanceAmount === null,
    );
  const state = usePageState({
    ...currency,
    hasData: isRead ? !isBlank && !isAwaited : undefined,
  });
  const waits = isPending || (isRead && state.is === 'unread');
  const recalculating = state.is === 'recalculating';
  const isFirstFetch = state.is === 'firstFetch';
  const failed = connections.filter((one) => isConnectedBank(one) && failedFirstFetch(one));
  const isFailureNamed =
    failed.length > 0 && ['data', 'bankFailed'].includes(withoutCurrency(state).is);
  const isAlone = !waits && (isFirstFetch ? isMessageAlone(state) : isBlank);
  const isOutline = isFirstFetch && !isAlone;
  const isAsking = Boolean(currency.settings && asksForCurrency(currency.settings));
  usePageContent(isRead && !waits && !isAlone && !isOutline && !recalculating);
  const failure = isFailureNamed && <FirstFetchFailedMessage connections={failed} isInAccounts />;
  const message = () => {
    if (waits) return undefined;
    if (state.is === 'firstFetch') return <FirstFetchMessage connections={state.connections} />;
    if (isBlank) return isFailureNamed ? failure : <AddFirstData page='accounts' />;
    if (recalculating) return <RecalculatingTotals currency={state.currency} />;
    if (isAsking) return <ReportingCurrencySetup />;
    return currencyNote && <CurrencyNote {...currencyNote} />;
  };
  const entry = accountId ? entries.find(({account}) => account.id === accountId) : undefined;
  const panelOpen = !!accountId && !isPending && !isError;
  const [totalFigure, pastTotal] = useScrolledAbove(48);
  const closeAccount = () => {
    const {search} = router.state.location;
    if (!accountId || search.accountId !== accountId) return;
    keepRowInView('main [data-testid^="account-row-"]', accountRowOf(accountId));
    void navigate({
      search: (prev) => ({...prev, accountId: undefined}),
      replace: true,
      resetScroll: false,
    }).then(() => {
      accountRowOf(accountId)?.focus({preventScroll: true});
    });
  };
  const [sheetRef, closeTopmost] = useEscapeToTopmost(closeAccount);
  const coveredThrough = (id: string) => coveredThroughOf(coverage, id);
  const pickedDay = usePickedDay(day);
  const onRange = (next: BalanceRange) =>
    void navigate({
      search: (prev) => ({...prev, range: next === '1y' ? undefined : next, day: undefined}),
      replace: true,
      resetScroll: false,
    });
  const line = {range, onRange, pickedDay};

  const joinConnection = connections.find(({id}) => id === joinFor) ?? null;
  const panelProps: Omit<AccountPanelProps, 'pinClose' | 'renderTitle'> = {
    entry,
    banks: ownerBanks(connections),
    coveredThrough: entry ? coveredThrough(entry.account.id) : undefined,
    besideSync: !!entry && importedBesideSync(entry.account, connections),
    imports: imports.data,
    importOn,
    bankSync,
    now,
    onImport: addData.openImport,
    onOpenImport: (summary, event) => addData.showImport({kind: 'summary', summary}, event),
    onClose: closeAccount,
  };

  if (isAlone)
    return (
      <PageFrame className='mb-6'>
        <PageTitle>Accounts</PageTitle>
        <LoneMessage>{message()}</LoneMessage>
      </PageFrame>
    );

  return (
    <>
      <LoadingBar isPending={isPending} />
      <AppBodyLayout>
        <div data-testid='accounts-page'>
          <AccountsHeader
            attention={attentionCount(connections, now, bankSync)}
            total={total}
            showTotal={pastTotal}
          />
          <div className='mt-4 grid grid-cols-1'>
            <MessagePlace className='pb-8'>{message()}</MessagePlace>
            {isOutline ? (
              <Outline>
                <AccountsBones {...line} />
              </Outline>
            ) : (
              <AccountsList
                waitsForMessage={!currency.isCurrencyKnown}
                isAsking={isAsking}
                recalculating={recalculating}
                failure={failure}
                connections={connections}
                isPending={waits}
                awaitsCoverage={awaitsCoverage}
                isError={isError}
                error={query.error}
                onRetry={() => query.refetch()}
                coveredThrough={coveredThrough}
                bankSync={bankSync}
                now={now}
                openId={panelOpen ? accountId : undefined}
                onOpen={(id) => {
                  const row = accountRowOf(id);
                  if (row) keepInPlace(row);
                  void navigate({
                    search: (prev) => ({...prev, accountId: id}),
                    replace: true,
                    resetScroll: false,
                  });
                }}
                onImport={importOn ? addData.openImport : undefined}
                candidates={bankSync ? candidates : []}
                onReview={setJoinFor}
                line={line}
                totalRef={totalFigure}
              />
            )}
          </div>
        </div>
      </AppBodyLayout>
      {panelOpen && hasRail && (
        <DetailsRail label='Account details' onClose={closeAccount}>
          <AccountPanel {...panelProps} pinClose />
        </DetailsRail>
      )}
      {!hasRail && (
        <Drawer open={panelOpen} onOpenChange={(open) => !open && closeAccount()}>
          <DrawerContent
            ref={sheetRef}
            onEscapeKeyDown={closeTopmost}
            data-testid='account-sheet'
            className='max-h-[90dvh] gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)]'
          >
            <DrawerDescription className='sr-only'>
              The account&apos;s balance, details, transactions and imports
            </DrawerDescription>
            {panelOpen && (
              <AccountPanel
                {...panelProps}
                pinClose={false}
                renderTitle={(title) =>
                  entry ? <DrawerTitle asChild>{title}</DrawerTitle> : title
                }
              />
            )}
            {panelOpen && !entry && <DrawerTitle className='sr-only'>Account</DrawerTitle>}
          </DrawerContent>
        </Drawer>
      )}
      <JoinDialog
        open={
          !!joinConnection &&
          candidates.some(({syncedConnectionId}) => syncedConnectionId === joinFor)
        }
        onOpenChange={(open) => !open && setJoinFor(null)}
        connection={joinConnection}
        candidates={candidates.filter(({syncedConnectionId}) => syncedConnectionId === joinFor)}
        connections={connections}
      />
    </>
  );
}
