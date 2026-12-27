import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import {useEffect, useMemo, useRef, useState} from 'react';

import {DetailsRail} from '@/components/shared/details-rail';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {LoadingBar} from '@/components/shared/loading-bar';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {ConnectBankButton} from '@/features/add-data/components/connect-bank-button';
import {type ConnectResult, useAddData} from '@/features/add-data/use-add-data';
import {dataCoverageQueryOptions} from '@/features/banking/api/data-coverage';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {attentionCount, coveredThroughOf} from '@/features/banking/utils/account-freshness';
import {groupAccounts, importedBesideSync} from '@/features/banking/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {ReportingCurrencySetup} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useHasRail} from '@/hooks/use-has-rail';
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
import {AccountsEmpty, AccountsHeader, AccountsList} from './accounts-list';

const accountRowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="account-row-${CSS.escape(id)}"]`);

type AccountsPageProps = {
  search: {result?: ConnectResult; accountId?: string; range?: BalanceRange; day?: string};
};

export function AccountsPage({search: {result, accountId, range = '1y', day}}: AccountsPageProps) {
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
  const {data: coverage} = useQuery(dataCoverageQueryOptions(today));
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
  const entry = accountId ? entries.find(({account}) => account.id === accountId) : undefined;
  const panelOpen = !!accountId && !isPending && !isError;
  const total = isPending || isError ? null : groupAccounts(connections, now, bankSync).total;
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
          <div className='mt-4 grid grid-cols-1 gap-4'>
            <div className='pb-4 empty:hidden'>
              <ReportingCurrencySetup />
            </div>
            <AccountsList
              connections={connections}
              isPending={isPending}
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
              line={{range, onRange, pickedDay}}
              totalRef={totalFigure}
              empty={
                <AccountsEmpty
                  importOn={imports.state !== 'off'}
                  onImport={addData.openImport}
                  connectButton={
                    <ConnectBankButton
                      onClick={addData.openConnect}
                      isStarting={addData.isStarting}
                    />
                  }
                />
              }
            />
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
