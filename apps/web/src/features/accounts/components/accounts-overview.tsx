import {Link} from '@tanstack/react-router';
import type {BankConnection, BankImportSummary} from '@wisp/contracts';
import {ChevronRight, Landmark} from 'lucide-react';
import type {ReactNode} from 'react';

import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {Card} from '@/components/ui/card';
import {type BankLogos, bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {Bone, TextBone, TileRowsSkeleton} from '@/features/dashboard/components/loading';
import {useBankSync} from '@/hooks/use-current-account';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {accountFreshness} from '../utils/account-freshness';
import {
  type AccountEntry,
  type Money,
  accountBalance,
  groupAccounts,
} from '../utils/account-groups';
import {headlineFigure} from '../utils/account-labels';
import {AccountSource, AccountTile, FreshnessLine} from './account-parts';

function emptyDescription(bankSync: boolean, importable: boolean) {
  if (!bankSync) return 'Import a statement file from your bank to see its accounts here.';
  if (importable)
    return 'Connect a bank to keep its accounts up to date, or import statement files.';
  return 'Connect a bank to bring its accounts in.';
}

const ROW =
  'relative grid min-h-15 w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] max-sm:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-left has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ring';

export function AccountsOverview({
  connections,
  isPending,
  isError,
  error,
  onRetry,
  imports,
  importable,
  emptyActions,
  now,
}: {
  connections: BankConnection[];
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => unknown;
  imports?: BankImportSummary[];
  /** Statement files can be imported, so the empty state names that way in. */
  importable: boolean;
  emptyActions: ReactNode;
  now: number;
}) {
  const bankLogos = useBankLogos(!isPending && !isError);
  const bankSync = useBankSync();

  if (isPending)
    return (
      <div role='status' aria-label='Loading accounts' className='grid grid-cols-1 gap-3'>
        <Card aria-hidden='true' className='p-4'>
          <p className='text-body-small'>
            <TextBone className='w-[8em]' />
          </p>
          <Bone className='mt-1 h-9 w-[7em]' />
        </Card>
        <Card aria-hidden='true' className='overflow-hidden p-0'>
          <p className='px-4 pt-4 text-card-title'>
            <TextBone className='w-[4em]' />
          </p>
          <ul className='mt-2 grid grid-cols-1 px-1'>
            <TileRowsSkeleton count={2} />
          </ul>
        </Card>
      </div>
    );
  if (isError)
    return <LoadErrorState title="Couldn't load accounts" error={error} onRetry={onRetry} />;

  const {groups, total, hidden} = groupAccounts(connections, now, bankSync);
  if (groups.length === 0 && hidden.length === 0)
    return (
      <StateMessage
        icon={Landmark}
        title='No accounts yet'
        description={emptyDescription(bankSync, importable)}
      >
        {emptyActions}
      </StateMessage>
    );

  const row = (entry: AccountEntry) => (
    <li key={entry.account.id}>
      <AccountRow entry={entry} bankLogos={bankLogos} imports={imports} now={now} />
    </li>
  );

  return (
    <div className='grid grid-cols-1 gap-3' data-testid='accounts-overview'>
      {total && groups.length > 0 && (
        <Card className='p-4' data-testid='accounts-total'>
          <p className='text-body-small text-muted-foreground'>Across all accounts</p>
          <p className={headlineFigure(money(total))}>{money(total)}</p>
        </Card>
      )}
      {groups.map((group) => (
        <Card
          key={group.type}
          role='region'
          aria-labelledby={`accounts-${group.type}-heading`}
          data-testid={`accounts-group-${group.type}`}
          className='overflow-hidden p-0'
        >
          <header className='flex items-baseline justify-between gap-3 px-4 pt-4'>
            <h2 id={`accounts-${group.type}-heading`} className='text-card-title'>
              {group.label}
            </h2>
            {/* Each figure shows once: with one group, its total is the one above. */}
            {group.total && groups.length > 1 && (
              <span className='numeric text-body-small text-muted-foreground'>
                {money(group.total)}
              </span>
            )}
          </header>
          <ul className='mt-2 grid grid-cols-1 divide-y divide-border/60'>
            {group.accounts.map(row)}
          </ul>
        </Card>
      ))}
      {hidden.length > 0 && <HiddenAccounts entries={hidden} bankLogos={bankLogos} />}
    </div>
  );
}

/** Hidden accounts stay reachable here; showing one again is on its page. */
function HiddenAccounts({entries, bankLogos}: {entries: AccountEntry[]; bankLogos: BankLogos}) {
  return (
    <Card
      role='region'
      aria-labelledby='accounts-hidden-heading'
      data-testid='accounts-hidden'
      className='overflow-hidden p-0'
    >
      <h2 id='accounts-hidden-heading' className='px-4 pt-4 text-card-title'>
        Hidden
      </h2>
      <ul className='mt-2 grid grid-cols-1 divide-y divide-border/60'>
        {entries.map(({account, connection}) => {
          const balance = accountBalance(account);
          return (
            <li
              key={account.id}
              data-testid={`account-row-${account.id}`}
              className={cn(ROW, 'gap-y-0 text-muted-foreground hover:wash-hover')}
            >
              <AccountTile
                connection={connection}
                artwork={bankLogos[bankLogoKey(connection.aspspName, connection.aspspCountry)]}
                className='row-span-2'
              />
              <Link
                to='/accounts/$accountId'
                params={{accountId: account.id}}
                className='block min-w-0 truncate text-body outline-none after:absolute after:inset-0'
              >
                {accountName(account)}
              </Link>
              <span className='numeric text-body whitespace-nowrap sm:row-span-2'>
                {balance ? money(balance) : null}
              </span>
              <ChevronRight
                aria-hidden='true'
                className='row-span-2 size-4 text-faint max-sm:hidden'
              />
              <span className='col-start-2 truncate text-body-small max-sm:col-span-2'>
                <AccountSource account={account} connection={connection} compact />
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function AccountRow({
  entry: {account, connection},
  bankLogos,
  imports,
  now,
}: {
  entry: AccountEntry;
  bankLogos: BankLogos;
  imports?: BankImportSummary[];
  now: number;
}) {
  const name = accountName(account);
  const balance = accountBalance(account);
  const converted =
    balance &&
    balance.amount !== 0 &&
    connection.baseCurrency &&
    account.currency !== connection.baseCurrency &&
    account.currentBalanceInBaseCurrency
      ? formatCurrency(Number(account.currentBalanceInBaseCurrency), connection.baseCurrency)
      : null;
  const bankSync = useBankSync();
  const freshness = accountFreshness({connection, accountId: account.id, imports, now, bankSync});

  return (
    // Always two lines, so rows keep one height; actions (reconnect, import, balance) live on the account's page.
    <div className={cn(ROW, 'gap-y-0 hover:wash-hover')} data-testid={`account-row-${account.id}`}>
      <AccountTile
        connection={connection}
        artwork={bankLogos[bankLogoKey(connection.aspspName, connection.aspspCountry)]}
        className='row-span-2'
      />
      <Link
        to='/accounts/$accountId'
        params={{accountId: account.id}}
        className='block min-w-0 truncate text-body outline-none after:absolute after:inset-0'
      >
        {name}
      </Link>
      {/* On phones the second line runs under a one-line amount too. */}
      <span
        className={cn(
          'flex flex-col items-end text-right',
          converted ? 'row-span-2' : 'sm:row-span-2',
        )}
      >
        {balance && (
          <span className='block numeric text-body whitespace-nowrap'>{money(balance)}</span>
        )}
        {converted && (
          <span className='block numeric text-body-small whitespace-nowrap text-muted-foreground'>
            ≈ {converted}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden='true' className='row-span-2 size-4 text-faint max-sm:hidden' />
      <span
        className={cn(
          'col-start-2 flex min-w-0 items-start gap-x-2 text-body-small text-muted-foreground',
          !converted && 'max-sm:col-span-2',
        )}
      >
        {/* An imported-files account has no bank to name, so a phone gives the line to its status. */}
        <span
          className={cn(
            'min-w-0 shrink-[100] truncate',
            isFileConnection(connection) && 'max-sm:hidden',
          )}
        >
          <AccountSource account={account} connection={connection} compact />
        </span>
        <FreshnessLine freshness={freshness} compact className='min-w-0' />
      </span>
    </div>
  );
}

function money(value: Money) {
  return formatCurrency(value.amount, value.currency);
}
