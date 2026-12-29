import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import {useEffect, useMemo, useRef, useState} from 'react';

import {FailedLoad} from '@/components/core/failed-load';
import {PageColumns, PageFrame, UnderTitleRow} from '@/components/core/page-columns';
import {SidePlace} from '@/components/core/side-place';
import {useWide} from '@/components/core/use-wide';
import {LoneMessage, MessageAbove} from '@/components/shared/lone-message';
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
import {useEscape} from '@/hooks/use-escape';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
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
import {useOpenedAccount} from '../hooks/use-opened-account';
import {ownerBanks} from '../utils/account-labels';
import {accountMix} from '../utils/account-mix';
import type {BalanceRange} from '../utils/balance-range';
import {shownAccounts} from '../utils/missing-total';
import {JoinDialog} from './account-join-dialog';
import {MoneyMix, MoneyMixBones} from './account-mix';
import {AccountPanel, type AccountPanelProps} from './account-panel';
import {AccountsBones, AccountsList} from './accounts-list';
import {AccountsTitle} from './accounts-title';

type AccountsPageProps = {
  search: {
    result?: ConnectResult;
    accountId?: string;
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
  const {result, accountId, day} = search;
  const range: BalanceRange = search.range ?? '1y';
  const navigate = useNavigate({from: '/accounts/'});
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
  const {data: coverage, isLoading: isCoverageLoading} = useQuery(dataCoverageQueryOptions(today));
  const awaitsCoverage = useIsInTime(isCoverageLoading ? today : null) && isCoverageLoading;
  const wide = useWide();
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
  const hasReceived = entries.some(
    ({account, connection}) => hasAnswered(connection) || account.currentBalanceAmount !== null,
  );
  const state = usePageState({
    ...currency,
    hasData: isRead ? hasReceived : undefined,
  });
  const waits = isPending || (isRead && state.is === 'unread');
  const recalculating = state.is === 'recalculating';
  const isFirstFetch = state.is === 'firstFetch';
  const failed = connections.filter((one) => isConnectedBank(one) && failedFirstFetch(one));
  const isFailureNamed =
    failed.length > 0 && ['data', 'bankFailed'].includes(withoutCurrency(state).is);
  const isMainMessage = !waits && (isMessageAlone(state) || (isBlank && !isFirstFetch));
  const isAlone = isMainMessage && isBlank;
  const isOutline = isFirstFetch && !isMainMessage;
  const isAsking = Boolean(currency.settings && asksForCurrency(currency.settings));
  usePageContent(
    isRead && !waits && (!isMainMessage || isAsking) && !isAlone && !isOutline && !recalculating,
  );
  const bankFailure = isFailureNamed && (
    <FirstFetchFailedMessage page='accounts' connections={failed} />
  );
  const message = () => {
    if (waits) return undefined;
    if (state.is === 'firstFetch')
      return <FirstFetchMessage page='accounts' connections={state.connections} />;
    if (state.is === 'bankFailed')
      return <FirstFetchFailedMessage page='accounts' connections={state.connections} />;
    if (isBlank && isFailureNamed) return bankFailure;
    if (isBlank || state.is === 'nothing') return <AddFirstData page='accounts' />;
    if (recalculating) return <RecalculatingTotals currency={state.currency} />;
    if (isAsking) return <ReportingCurrencySetup />;
    return currencyNote && <CurrencyNote {...currencyNote} />;
  };
  const entry = accountId ? entries.find(({account}) => account.id === accountId) : undefined;
  const panelOpen = !!accountId && !isPending && !isError;
  const [totalFigure, pastTotal] = useScrolledAbove(48);
  const {openAccount, closeAccount, returnFocus} = useOpenedAccount(search);
  useEscape(() => wide && panelOpen && closeAccount());
  const [sheetRef, closeTopmost] = useEscapeToTopmost(closeAccount);
  const coveredThrough = (id: string) => coveredThroughOf(coverage, id);
  const pickedDay = usePickedDay(day);
  const onRange = (next: BalanceRange) =>
    void navigate({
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

  const title = (
    <AccountsTitle
      attention={attentionCount(connections, now, bankSync)}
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
        isFailureNamed={isFailureNamed}
        hasNothingYet={!hasReceived}
        connections={connections}
        isPending={waits}
        awaitsCoverage={awaitsCoverage}
        coveredThrough={coveredThrough}
        bankSync={bankSync}
        now={now}
        openId={panelOpen ? accountId : undefined}
        onOpen={openAccount}
        onImport={importOn ? addData.openImport : undefined}
        candidates={bankSync ? candidates : []}
        onReview={setJoinFor}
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
              {!isAlone && list()}
            </UnderTitleRow>
          }
          side={
            wide &&
            (panelOpen || besideList) && (
              <SidePlace
                list={besideList}
                panel={{
                  isOpen: panelOpen,
                  content: panelOpen && <AccountPanel {...panelProps} pinClose />,
                }}
              />
            )
          }
          sideLabel={panelOpen ? 'Account details' : undefined}
        />
      </PageFrame>
      {!wide && (
        <Drawer open={panelOpen} onOpenChange={(open) => !open && closeAccount()}>
          <DrawerContent
            ref={sheetRef}
            onEscapeKeyDown={closeTopmost}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              returnFocus();
            }}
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
