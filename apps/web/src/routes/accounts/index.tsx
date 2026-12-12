import {useQuery, useQueryClient} from '@tanstack/react-query';
import {createFileRoute, useNavigate, useRouter} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import {useEffect, useMemo, useState} from 'react';
import {z} from 'zod';

import {DetailsRail} from '@/components/shared/details-rail';
import {AppBodyLayout} from '@/components/shared/layout/app-body';
import {LoadingBar} from '@/components/shared/loading-bar';
import {Drawer, DrawerContent, DrawerDescription, DrawerTitle} from '@/components/ui/drawer';
import {
  joinCandidatesQueryOptions,
  useJoinCandidates,
} from '@/features/accounts/api/use-join-candidates';
import {JoinDialog} from '@/features/accounts/components/account-join-dialog';
import {AccountPanel, type AccountPanelProps} from '@/features/accounts/components/account-panel';
import {
  AccountsEmpty,
  AccountsHeader,
  AccountsList,
} from '@/features/accounts/components/accounts-list';
import {attentionCount, coveredThroughOf} from '@/features/accounts/utils/account-freshness';
import {groupAccounts, importedBesideSync} from '@/features/accounts/utils/account-groups';
import {ownerBanks} from '@/features/accounts/utils/account-labels';
import type {BalanceRange} from '@/features/accounts/utils/balance-range';
import {useAddData} from '@/features/add-data/use-add-data';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {ConnectBankButton} from '@/features/banking/components/connect-bank-steps';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {useBankImports} from '@/features/file-import/api/use-bank-imports';
import {dataCoverageQueryOptions} from '@/features/home/api/use-home-reads';
import {ReportingCurrencySetup} from '@/features/reporting-currency/components/reporting-currency-setup';
import {useHasRail} from '@/hooks/use-has-rail';
import {useLocalDate} from '@/hooks/use-local-date';
import {useNow} from '@/hooks/use-now';
import {useScrolledAbove} from '@/hooks/use-scrolled-above';
import {formatCurrency} from '@/utils/format-currency';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {keepInPlace, keepRowInView} from '@/utils/page-scroller';
import {pageHead} from '@/utils/page-title';
import {savedDataStatus} from '@/utils/query-status';

const accountRowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="account-row-${CSS.escape(id)}"]`);

const bankConnectionResultSchema = z.enum(['connected', 'no_accounts', 'cancelled', 'error']);

const searchSchema = z.object({
  result: bankConnectionResultSchema.optional(),
  /** The account open in the rail, or in a sheet on phones. */
  accountId: z.string().optional().catch(undefined),
  range: z.enum(['3m', 'all']).optional().catch(undefined),
});

export const Route = createFileRoute('/accounts/')({
  head: pageHead('Accounts'),
  component: AccountsIndex,
  validateSearch: zodValidator(searchSchema),
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function AccountsIndex() {
  const navigate = useNavigate({from: Route.fullPath});
  const router = useRouter();
  const queryClient = useQueryClient();
  const {result, accountId, range = '1y'} = Route.useSearch();
  const {bankConnections, ...query} = useGetAllBankConnections();
  const {isPending, isError} = savedDataStatus({...query, data: bankConnections});
  // The import list answers 404 while file import is off; until it answers, the page shows nothing of it.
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

  // The bank sends the owner back here: the result shows once, and the address loses it.
  useEffect(() => {
    if (!result) return;

    // Only a connection started before bank sync was taken away comes back without it, and has nothing to show.
    if (bankSync) {
      // After a bank's approval, the accounts it may already hold as imported ones are asked about once, for the bank
      // just connected: the newest synced connection, as each approval adds one. That question confirms the
      // connection in place of the toast. A failed read leaves the Review line to ask later.
      if (result === 'connected')
        void Promise.all([
          queryClient.fetchQuery({...joinCandidatesQueryOptions, staleTime: 0}),
          queryClient.fetchQuery({...bankConnectionsQueryOptions, staleTime: 0}),
        ])
          .then(([open, latest]) => {
            const newest = latest
              .filter((connection) => !isFileConnection(connection))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            if (newest && open.some(({syncedConnectionId}) => syncedConnectionId === newest.id))
              setJoinFor(newest.id);
            else connectReturned(result);
          })
          .catch(() => connectReturned(result));
      else connectReturned(result);
    }
    void navigate({search: (prev) => ({...prev, result: undefined}), replace: true});
  }, [bankSync, connectReturned, navigate, queryClient, result]);

  const entries = connections.flatMap((connection) =>
    connection.bankAccounts.map((account) => ({account, connection})),
  );
  const entry = accountId ? entries.find(({account}) => account.id === accountId) : undefined;
  const panelOpen = !!accountId && !isPending && !isError;
  const total = isPending || isError ? null : groupAccounts(connections, now, bankSync).total;
  // The pinned title row is 3rem tall from lg, the only widths where it shows the total.
  const [totalFigure, pastTotal] = useScrolledAbove(48);
  // A removal finishing after its panel has gone closes only the account it was started from.
  const closeAccount = () => {
    if (!accountId || router.state.location.search.accountId !== accountId) return;
    keepRowInView('main [data-testid^="account-row-"]', accountRowOf(accountId));
    void navigate({
      search: (prev) => ({...prev, accountId: undefined}),
      replace: true,
      resetScroll: false,
    }).then(() => {
      accountRowOf(accountId)?.focus({preventScroll: true});
    });
  };
  const coveredThrough = (id: string) => coveredThroughOf(coverage, id);
  const onRange = (next: BalanceRange) =>
    void navigate({
      search: (prev) => ({...prev, range: next === '1y' ? undefined : next}),
      replace: true,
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
            total={total ? formatCurrency(total.amount, total.currency) : undefined}
            showTotal={pastTotal}
          />
          <div className='mt-4 grid grid-cols-1 gap-4'>
            <ReportingCurrencySetup />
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
              range={range}
              onRange={onRange}
              totalRef={totalFigure}
              empty={
                <AccountsEmpty
                  bankSync={bankSync}
                  importOn={importOn}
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
