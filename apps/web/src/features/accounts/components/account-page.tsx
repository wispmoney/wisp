import {Link, useNavigate, useRouter} from '@tanstack/react-router';
import type {BankAccount, BankConnection, BankImportSummary} from '@wisp/contracts';
import {addMonths, endOfMonth, format, isSameYear, parseISO} from 'date-fns';
import {EyeOff, FileQuestion, FileUp, RefreshCw} from 'lucide-react';
import {type MouseEvent, type ReactNode, useState} from 'react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {accountName, formatAccountType} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {useGetBankBalanceTrend} from '@/features/dashboard/api/use-get-bank-balance-trend';
import {BalanceChart, BalanceChartSkeleton} from '@/features/dashboard/components/balance-chart';
import {TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {parseCalendarDate, periodDrill} from '@/features/dashboard/utils/drill-links';
import {signed} from '@/features/dashboard/utils/format';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {useBankSync} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {useConnectBank} from '../api/use-connect-bank';
import {accountBalancePoints} from '../utils/account-balance-points';
import {accountFreshness} from '../utils/account-freshness';
import {accountBalance} from '../utils/account-groups';
import {headlineFigure} from '../utils/account-labels';
import {AccountSource, AccountTile, FreshnessLine} from './account-parts';
import {AccountSettingsCard} from './account-settings';
import {RemoveConnectionDialog} from './remove-connection-dialog';

const RECENT = 5;
const CHART_MONTHS = 12;
/** Shorter than on Insights: here the line is one card among several. */
const CHART_HEIGHT = 'min-h-52 sm:min-h-56';

export function AccountPage({
  account,
  connection,
  imports,
  importsList,
  onImport,
  balanceAction,
  today,
  now,
}: {
  account: BankAccount;
  connection: BankConnection;
  imports?: BankImportSummary[];
  importsList?: ReactNode;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  balanceAction?: ReactNode;
  today: string;
  now: number;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const {reconnect, isStarting} = useConnectBank();
  const bankLogos = useBankLogos(true);
  const files = isFileConnection(connection);
  const name = accountName(account);
  const bankSync = useBankSync();
  const freshness = accountFreshness({connection, accountId: account.id, imports, now, bankSync});
  const [removing, setRemoving] = useState(false);
  const transactions = useAccountTransactions(account.id);
  const transactionCount = transactions.data?.pages[0]?.total;
  const removalCounts =
    transactionCount === undefined
      ? null
      : {
          transactions: transactionCount,
          // The imports that go with it: those that wrote to no other account still there.
          imports:
            imports?.filter(
              (summary) =>
                summary.accounts.length > 0 && summary.accounts.every(({id}) => id === account.id),
            ).length ?? null,
        };

  return (
    <div className='grid grid-cols-1 gap-5 max-md:gap-4'>
      {/* The heading block sits 12px above the first card, closer than the page's gap between cards. */}
      {/* The tile is as tall as the title line and the line under it together. */}
      <header className='-mb-2 flex min-w-0 items-start gap-3 max-md:-mb-1'>
        <AccountTile
          connection={connection}
          artwork={bankLogos[bankLogoKey(connection.aspspName, connection.aspspCountry)]}
          className='size-11.5 text-body [&_svg]:size-5'
        />
        <div className='min-w-0'>
          <h1 className='text-page-title wrap-break-word'>{name}</h1>
          <div className='flex flex-wrap items-center gap-x-2.5 text-body-small text-muted-foreground'>
            <span className='wrap-break-word'>
              <AccountSource account={account} connection={connection} compact />
            </span>
            <FreshnessLine freshness={freshness} compact />
          </div>
        </div>
        {/* On the source line, so the heading keeps two lines; phones have room only for the word. */}
        {account.isHidden && (
          <p
            className='ml-auto flex shrink-0 items-center gap-1.5 self-end text-body-small whitespace-nowrap text-muted-foreground'
            data-testid='account-hidden-note'
          >
            <EyeOff aria-hidden='true' className='size-4 shrink-0' />
            <span className='sm:hidden'>Hidden</span>
            <span className='max-sm:hidden'>Hidden from your lists and totals</span>
          </p>
        )}
      </header>
      <div className='grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]'>
        <div className='grid min-w-0 grid-cols-1 gap-3'>
          <BalanceCard account={account} today={today} balanceAction={balanceAction} />
          <RecentTransactions account={account} query={transactions} />
          {importsList}
        </div>
        <div className='grid min-w-0 grid-cols-1 gap-3'>
          <AboutCard
            account={account}
            connection={connection}
            bankSync={bankSync}
            onImport={files ? onImport : undefined}
            hasFile={
              !!imports?.some((summary) => summary.accounts.some(({id}) => id === account.id))
            }
            canReconnect={!files && freshness.action === 'reconnect'}
            isStarting={isStarting}
            onReconnect={() => void reconnect(connection)}
          />
          <AccountSettingsCard
            account={account}
            connection={connection}
            removalCounts={removalCounts}
            onRemoveConnection={files ? undefined : () => setRemoving(true)}
          />
        </div>
      </div>
      {!files && (
        <RemoveConnectionDialog
          connection={connection}
          open={removing}
          onOpenChange={setRemoving}
          onRemoved={({kept}) => {
            setRemoving(false);
            // A kept account stays, now from statement files; a deleted one leaves nothing here. Once the owner has
            // moved on to another page, the removal's end takes them nowhere.
            const here = router.matchRoute({
              to: '/accounts/$accountId',
              params: {accountId: account.id},
            });
            if (!kept && here) void navigate({to: '/accounts', replace: true});
          }}
        />
      )}
    </div>
  );
}

export function AccountNotFound() {
  return (
    <StateMessage
      icon={FileQuestion}
      titleAs='h1'
      title='Account not found'
      description='It may have been removed, along with its bank connection or import.'
    >
      <Button variant='outline' asChild>
        <Link to='/accounts'>All accounts</Link>
      </Button>
    </StateMessage>
  );
}

function BalanceCard({
  account,
  today,
  balanceAction,
}: {
  account: BankAccount;
  today: string;
  balanceAction?: ReactNode;
}) {
  const navigate = useNavigate();
  const balance = accountBalance(account);
  const from = format(addMonths(parseISO(today), 1 - CHART_MONTHS), 'yyyy-MM-01');
  const trend = useGetBankBalanceTrend('month', from, today, today);
  const accepted = useFiguresCurrencyAccepted();
  const points =
    trend.balanceTrend && accepted(trend.balanceTrend.baseCurrency)
      ? accountBalancePoints(trend.balanceTrend, account.id)
      : null;
  const knownPoints = points?.filter((point) => point.balance !== null) ?? [];
  const known = knownPoints.length;
  const since = known > 1 ? knownPoints[0] : null;
  const latest = knownPoints[known - 1];
  const reported = account.balanceUpdatedAt;
  const chart = () => {
    if (points === null && trend.isError) return null;
    if (points === null) return <BalanceChartSkeleton className={CHART_HEIGHT} />;
    // A line needs two points; the running month is one of them.
    if (known > 1)
      return (
        <div className='mt-3 flex'>
          <BalanceChart
            points={points}
            unit='month'
            currency={trend.balanceTrend!.baseCurrency}
            className={CHART_HEIGHT}
            onPick={(month) => {
              const start = `${month}-01`;
              const end = format(endOfMonth(parseISO(start)), 'yyyy-MM-dd');
              void navigate({
                to: '/transactions',
                search: {
                  ...periodDrill(start, end < today ? end : today),
                  bankAccountIds: [account.id],
                },
              });
            }}
          />
        </div>
      );
    return null;
  };

  return (
    <Card className='p-4' data-testid='account-balance'>
      <h2 className='text-card-title'>Balance</h2>
      <div className='mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1'>
        {balance ? (
          <span className={headlineFigure(formatCurrency(balance.amount, balance.currency))}>
            {formatCurrency(balance.amount, balance.currency)}
          </span>
        ) : (
          <span className='text-body text-muted-foreground'>No balance yet</span>
        )}
        {balance && reported && (
          <span className='text-body-small text-muted-foreground'>
            on {shortDate(reported, today)}
          </span>
        )}
        {balanceAction}
      </div>
      {/* From the line's own first and last points, so it states what the line shows. */}
      {since && latest && (
        <p className='mt-0.5 text-body-small text-muted-foreground' data-testid='balance-change'>
          <span className='numeric'>
            {signed(latest.balance! - since.balance!, trend.balanceTrend!.baseCurrency)}
          </span>{' '}
          since {shortDay(since.end, today)}
        </p>
      )}
      {chart()}
    </Card>
  );
}

function useAccountTransactions(accountId: string) {
  return useTransactionPages(
    [...dashboardQueryKeys.root, 'account-transactions', accountId],
    {'filter[bankAccountIds][]': accountId},
    {pageSize: RECENT},
  );
}

function RecentTransactions({
  account,
  query,
}: {
  account: BankAccount;
  query: ReturnType<typeof useAccountTransactions>;
}) {
  const transactions = query.data?.pages[0]?.transactions;
  const list = () => {
    if (query.isPending)
      return (
        <ul aria-label='Loading transactions' className='grid grid-cols-1 px-1'>
          <TileRowsSkeleton count={3} />
        </ul>
      );
    if (!transactions)
      return (
        <LoadErrorState
          size='section'
          className='px-4 pb-4'
          title="Couldn't load transactions"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      );
    if (transactions.length === 0)
      return <p className='px-4 pb-4 text-body-small text-muted-foreground'>No transactions yet</p>;
    return (
      <ul className='divide-y divide-border/60'>
        {transactions.map((transaction) => (
          <li key={transaction.id}>
            <TransactionListRow
              transaction={transaction}
              flush
              link={{
                to: '/transactions',
                search: {bankAccountIds: [account.id], transactionId: transaction.id},
              }}
            />
          </li>
        ))}
      </ul>
    );
  };

  return (
    <Card
      role='region'
      aria-labelledby='account-transactions-heading'
      className='grid grid-cols-1 overflow-hidden p-0'
    >
      <header className='flex items-center justify-between gap-3 px-4 pt-4 pb-2'>
        <h2 id='account-transactions-heading' className='text-card-title'>
          Transactions
        </h2>
        {/* Its 44px touch target overhangs the padding, so the heading sits where other cards' do. */}
        {transactions?.length !== 0 && (
          <TextAction asChild className='-my-1 -mr-2 max-sm:-my-3 pointer-coarse:-my-3'>
            <Link to='/transactions' search={{bankAccountIds: [account.id]}}>
              All in Transactions
            </Link>
          </TextAction>
        )}
      </header>
      {list()}
    </Card>
  );
}

/** The account, and for a bank's account the connection it comes through: one record of facts. */
function AboutCard({
  account,
  connection,
  bankSync,
  onImport,
  hasFile,
  canReconnect,
  isStarting,
  onReconnect,
}: {
  account: BankAccount;
  connection: BankConnection;
  bankSync: boolean;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  /** A file has been imported into it, so the next one is a newer one. */
  hasFile: boolean;
  canReconnect: boolean;
  isStarting: boolean;
  onReconnect: () => void;
}) {
  const files = isFileConnection(connection);
  const covered = useCoveredDates(account.id);
  const synced = !files && bankSync;
  const consent = connection.consentValidUntil;
  const facts = [
    {label: 'Type', value: formatAccountType(account.cashAccountType) ?? 'Account'},
    !files && {label: 'Bank', value: connection.aspspName},
    account.maskedIdentifier && {label: 'Number', value: account.maskedIdentifier},
    {label: 'Currency', value: account.currency},
    (files || bankSync) && {label: 'Data from', value: files ? 'Imported files' : 'Bank sync'},
    synced && {
      label: 'Access until',
      value: consent ? format(new Date(consent), 'd MMM yyyy') : '—',
      warn: canReconnect,
    },
    synced && {
      label: 'Updated',
      value: connection.lastSyncedAt
        ? format(new Date(connection.lastSyncedAt), 'd MMM, HH:mm')
        : 'Never',
    },
    // A date range: given the full width, it stays on one line.
    {label: 'Covers', value: covered ?? '—', wide: true},
  ].filter((fact) => !!fact);

  return (
    <Card className='grid grid-cols-1 gap-4 p-4' data-testid='account-about'>
      <h2 className='text-card-title'>About this account</h2>
      <Facts facts={facts} />
      {canReconnect && (
        <Button disabled={isStarting} onClick={onReconnect}>
          <RefreshCw aria-hidden='true' />
          {isStarting ? 'Starting…' : 'Reconnect'}
        </Button>
      )}
      {onImport && (
        <Button variant='outline' onClick={onImport}>
          <FileUp aria-hidden='true' />
          {hasFile ? 'Import a newer file' : 'Import a file'}
        </Button>
      )}
    </Card>
  );
}

function Facts({facts}: {facts: {label: string; value: string; warn?: boolean; wide?: boolean}[]}) {
  return (
    <dl className='grid grid-cols-2 gap-x-4 gap-y-3'>
      {facts.map((fact) => (
        <div key={fact.label} className={cn('min-w-0', fact.wide && 'col-span-2')}>
          <dt className='text-label text-muted-foreground'>{fact.label}</dt>
          <dd className={cn('text-body wrap-break-word', fact.warn && 'text-warning')}>
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function useCoveredDates(accountId: string) {
  const filters = {'filter[bankAccountIds][]': accountId};
  const key = [...dashboardQueryKeys.root, 'account-transactions', accountId];
  const newest = useTransactionPages(key, filters, {pageSize: RECENT});
  const oldest = useTransactionPages(
    [...key, 'oldest'],
    {...filters, 'sort[by]': 'date', 'sort[order]': 'ASC'},
    {pageSize: RECENT},
  );
  const last = newest.data?.pages[0]?.transactions[0]?.date;
  const first = oldest.data?.pages[0]?.transactions[0]?.date;
  if (!first || !last) return null;
  const from = parseISO(first);
  const to = parseISO(last);
  return `${format(from, isSameYear(from, to) ? 'd MMM' : 'd MMM yyyy')} – ${format(to, 'd MMM yyyy')}`;
}

function shortDay(day: string, today: string) {
  const date = parseCalendarDate(day);
  return format(date, isSameYear(date, parseISO(today)) ? 'd MMM' : 'd MMM yyyy');
}

function shortDate(value: string, today: string) {
  const date = new Date(value);
  return format(date, isSameYear(date, parseISO(today)) ? 'd MMM' : 'd MMM yyyy');
}
