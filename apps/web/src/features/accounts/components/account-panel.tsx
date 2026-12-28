import {Link} from '@tanstack/react-router';
import {
  BANK_ACCOUNT_ALIAS_MAX_LENGTH,
  BANK_CONNECTION_ERROR_COPY,
  type BankAccount,
  type BankConnection,
  type BankImportSummary,
} from '@wisp/contracts';
import {format} from 'date-fns';
import {FileQuestion, FileUp, Landmark, Pencil, RefreshCw, Trash2} from 'lucide-react';
import {type MouseEvent, type ReactNode, useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';
import {FIELD_SAVE_STATE_ROOM, FieldSaveState} from '@/components/shared/field-save-state';
import {TileRowsSkeleton} from '@/components/shared/loading';
import {PanelCornerButton} from '@/components/shared/panel-corner-button';
import {
  PROPERTY_FIELD,
  PropertyHeader,
  PropertyList,
  PropertyRow,
  PropertyTitle,
} from '@/components/shared/property-list';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {SwitchRow} from '@/components/shared/switch-row';
import {TextAction} from '@/components/shared/text-action';
import {Button} from '@/components/ui/button';
import {fieldVariants} from '@/components/ui/field';
import {ScrollArea} from '@/components/ui/scroll-area';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import {ACCOUNT_TILE, AccountTypeIcon} from '@/features/banking/components/account-tiles';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';
import {useNameField} from '@/features/banking/hooks/use-name-field';
import {accountBankName} from '@/features/banking/utils/account-bank-name';
import {
  type AccountFreshness,
  accountFreshness,
  shortDate,
} from '@/features/banking/utils/account-freshness';
import {type AccountEntry, accountBalance} from '@/features/banking/utils/account-groups';
import {formatAccountType, realAccountName} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {useUpdateBankAccount} from '@/features/file-import/api/use-bank-account-settings';
import {AccountBalanceAction} from '@/features/file-import/components/account-balance';
import {ImportRow} from '@/features/file-import/components/imports-list';
import {balanceActionOf} from '@/features/file-import/utils/balance-copy';
import {useOpenersIn} from '@/hooks/use-opener';
import {useShownEntry} from '@/hooks/use-shown-entry';
import {withoutAccountNumbers} from '@/utils/account-numbers';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {accountDetail} from '../utils/account-labels';
import {removalVerb} from '../utils/connection-removal';
import {AccountBankPicker} from './account-bank-picker';
import {RemoveAccountDialog} from './remove-account-dialog';
import {RemoveConnectionDialog} from './remove-connection-dialog';
import {useAccountChart} from './use-account-chart';

const RECENT = 5;
const IMPORTS_SHOWN = 5;

const SCROLL_AREA =
  'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] [&_[data-radix-scroll-area-viewport]>div]:block! [&>[data-radix-scroll-area-viewport]]:min-h-0 [&>[data-radix-scroll-area-viewport]]:overscroll-contain';

export type AccountPanelProps = {
  entry: AccountEntry | undefined;
  banks: string[];
  coveredThrough?: string | null;
  besideSync: boolean;
  imports?: BankImportSummary[];
  importOn: boolean;
  bankSync: boolean;
  now: number;
  onImport: (event: MouseEvent<HTMLElement>) => void;
  onOpenImport: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
  onClose: () => void;
  pinClose: boolean;
  renderTitle?: (title: ReactNode) => ReactNode;
};

export function AccountPanel({pinClose, onClose, entry, ...props}: AccountPanelProps) {
  const headingRef = useRef<HTMLDivElement>(null);
  const id = entry?.account.id;
  const {opener} = useShownEntry();
  const shownId = useRef<string | null | undefined>(null);
  useEffect(() => {
    if (!pinClose || shownId.current === id) return;
    shownId.current = id;
    if (!opener) headingRef.current?.focus({preventScroll: true});
  }, [pinClose, id, opener]);
  const openers = useOpenersIn('account');
  const closeButton = (
    <PanelCornerButton
      action='close'
      place={pinClose ? 'pinned' : 'sheet'}
      label='Close account'
      onClick={onClose}
    />
  );
  return (
    <div {...openers} className='relative flex min-h-0 flex-1 flex-col' data-testid='account-panel'>
      {pinClose && closeButton}
      <ScrollArea
        key={id}
        type='auto'
        viewportProps={{'data-side-scroller': ''}}
        className={SCROLL_AREA}
      >
        <div
          ref={headingRef}
          tabIndex={-1}
          className='@container relative grid grid-cols-1 gap-6 px-4 pt-6 pb-6 outline-none'
        >
          {!pinClose && closeButton}
          {entry ? (
            <AccountProperties key={entry.account.id} entry={entry} onClose={onClose} {...props} />
          ) : (
            <StateMessage
              size='section'
              icon={FileQuestion}
              title={BANK_CONNECTION_ERROR_COPY.bank_account_not_found.title}
              description={BANK_CONNECTION_ERROR_COPY.bank_account_not_found.description}
            >
              <Button variant='outline' size='sm' onClick={onClose}>
                Close
              </Button>
            </StateMessage>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function AccountProperties({
  entry,
  banks,
  coveredThrough,
  besideSync,
  imports,
  importOn,
  bankSync,
  now,
  onImport,
  onOpenImport,
  onClose,
  renderTitle = (title) => title,
}: Omit<AccountPanelProps, 'entry' | 'pinClose'> & {entry: AccountEntry}) {
  const {account, connection} = entry;
  const imported = isFileConnection(connection);
  const freshness = accountFreshness({connection, coveredThrough, now, bankSync, besideSync});
  const {reconnect, isStarting} = useConnectBank();
  const balance = accountBalance(account);
  const figure = balance && formatCurrency(balance.amount, balance.currency);
  const bank = accountBankName(account);
  const name = useAccountName()(account);
  const detail = accountDetail(account, name);
  const transactions = useAccountTransactions(account.id);
  const own = (imports ?? []).filter((summary) =>
    summary.accounts.some(({id}) => id === account.id),
  );
  const canReconnect = !imported && bankSync && freshness.action === 'reconnect';
  const balanceLine = useAccountChart(account);
  const widest = Math.max(figure?.length ?? 0, balanceLine.longest);

  return (
    <>
      <PropertyHeader
        kind={{icon: Landmark, label: 'Account'}}
        amount={balanceLine.figure ?? figure ?? undefined}
        longAmount={widest > 12}
        amountTestId='account-balance'
        tile={
          <span aria-hidden='true' className={cn(ACCOUNT_TILE, 'size-7 [&_svg]:size-3.5')}>
            <AccountTypeIcon type={account.cashAccountType} />
          </span>
        }
        title={renderTitle(<PropertyTitle>{name}</PropertyTitle>)}
        caption={
          <span className='flex flex-wrap'>
            <span className='max-w-full truncate' title={bank}>
              {bank}
            </span>
            {detail && <span>{`\u00a0· ${detail}`}</span>}
          </span>
        }
      />
      {imported && importOn && <BalanceSource account={account} />}
      {canReconnect && (
        <Button
          variant='tonal'
          disabled={isStarting}
          onClick={() => void reconnect(connection)}
          className='max-sm:h-11'
        >
          <RefreshCw aria-hidden='true' />
          {isStarting ? 'Starting…' : 'Reconnect'}
        </Button>
      )}
      {balanceLine.chart}
      <div className='grid grid-cols-1'>
        <PropertyList>
          <NameRow account={account} connection={connection} />
          <PropertyRow label='Status' data-testid='account-status'>
            <Status freshness={freshness} />
          </PropertyRow>
          {!imported && bankSync && (
            <PropertyRow label='Access until'>
              <span className={cn(canReconnect && 'text-warning')}>
                {connection.consentValidUntil
                  ? format(new Date(connection.consentValidUntil), 'd MMM yyyy')
                  : '—'}
              </span>
            </PropertyRow>
          )}
          <PropertyRow label='Type'>
            {formatAccountType(account.cashAccountType) ?? 'Account'}
          </PropertyRow>
          {imported ? (
            <AccountBankPicker account={account} connection={connection} banks={banks} />
          ) : (
            <PropertyRow label='Bank'>{bank}</PropertyRow>
          )}
          {account.maskedIdentifier && (
            <PropertyRow label='Number'>{account.maskedIdentifier}</PropertyRow>
          )}
          <PropertyRow label='Currency'>{account.currency}</PropertyRow>
        </PropertyList>
        <HideSetting account={account} connection={connection} />
        <RemoveLine
          entry={entry}
          imports={imports}
          transactionCount={transactions.data?.pages[0]?.total}
          onRemoved={onClose}
        />
      </div>
      <RecentTransactions account={account} query={transactions} />
      {importOn && (imported || own.length > 0) && (
        <AccountImports
          accountId={account.id}
          imports={own}
          stale={imported && freshness.tone === 'warning'}
          onImport={onImport}
          onOpenImport={onOpenImport}
        />
      )}
    </>
  );
}

function Status({freshness}: {freshness: AccountFreshness}) {
  return (
    <>
      <span className={cn('block', freshness.tone === 'warning' && 'text-warning')}>
        {freshness.label}
      </span>
      {freshness.detail && (
        <span className='block text-body-small text-muted-foreground'>{freshness.detail}</span>
      )}
    </>
  );
}

function BalanceSource({account}: {account: BankAccount}) {
  const action = balanceActionOf(account);
  const day = account.balanceSourceDate && shortDate(account.balanceSourceDate);
  const source = () => {
    if (account.currentBalanceAmount === null) return 'No balance yet';
    if (account.balanceSource === 'stated') return day ? `Entered ${day}` : 'Entered by you';
    return day ? `From your statement of ${day}` : 'From your statements';
  };
  return (
    <p
      className='-mt-4 flex flex-wrap items-center gap-x-1 text-body-small text-muted-foreground'
      data-testid='account-balance-source'
    >
      <span>{source()}</span>
      {action && <AccountBalanceAction account={account} action={action} />}
    </p>
  );
}

function NameRow({account, connection}: {account: BankAccount; connection: BankConnection}) {
  const {updateBankAccount, isPending, variables} = useUpdateBankAccount();
  const saving = isPending && variables?.alias !== undefined;
  const bankName = realAccountName({...account, alias: null});
  const [draft, setDraft] = useState(realAccountName(account));
  const {onBlur, ...field} = useNameField(draft);
  const [saved, setSaved] = useState(false);
  const id = `account-${account.id}-name`;
  const saveState = () => {
    if (saving) return 'saving';
    return saved ? 'saved' : 'idle';
  };

  const save = async () => {
    const typed = draft.trim();
    const alias = typed === '' || typed === bankName ? null : typed;
    if (alias === account.alias) {
      setDraft(realAccountName(account));
      return;
    }
    try {
      const updated = await updateBankAccount({
        connectionId: connection.id,
        accountId: account.id,
        alias,
      });
      setDraft(realAccountName(updated));
      setSaved(true);
    } catch (error) {
      if (!wasToasted(error))
        notice.failure("Couldn't rename the account. Try again.", {
          id: `account-rename-failed-${account.id}`,
        });
    }
  };

  return (
    <PropertyRow label='Name' htmlFor={id}>
      <div className={cn('relative', PROPERTY_FIELD)}>
        <input
          id={id}
          {...field}
          autoComplete='off'
          maxLength={BANK_ACCOUNT_ALIAS_MAX_LENGTH}
          placeholder={withoutAccountNumbers(bankName)}
          aria-describedby={`${id}-status`}
          onChange={(event) => {
            setDraft(event.target.value);
            setSaved(false);
          }}
          onBlur={() => {
            onBlur();
            void save();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape' && draft !== realAccountName(account)) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(realAccountName(account));
            }
          }}
          className={cn(
            fieldVariants({variant: 'quiet'}),
            'peer block h-8 w-full text-base text-ellipsis max-sm:h-11 md:text-body pointer-coarse:h-11',
            saveState() === 'idle' ? 'pr-10' : FIELD_SAVE_STATE_ROOM,
          )}
        />
        {saveState() === 'idle' && (
          <Pencil
            aria-hidden='true'
            className='pointer-events-none absolute inset-y-0 right-3.25 my-auto size-4 opacity-50 peer-focus:hidden'
          />
        )}
        <FieldSaveState id={`${id}-status`} state={saveState()} />
      </div>
    </PropertyRow>
  );
}

function HideSetting({account, connection}: {account: BankAccount; connection: BankConnection}) {
  const {updateBankAccount, isPending, variables} = useUpdateBankAccount();
  const hiding = isPending && variables?.isHidden !== undefined;
  const hidden = hiding ? !!variables?.isHidden : account.isHidden;
  const name = useAccountName()(account);
  return (
    <SwitchRow
      flush
      data-testid='account-hidden-setting'
      label='Hide from lists and totals'
      checked={hidden}
      disabled={hiding}
      switchTestId='account-hidden-switch'
      onCheckedChange={async (isHidden) => {
        try {
          await updateBankAccount({connectionId: connection.id, accountId: account.id, isHidden});
        } catch (error) {
          if (!wasToasted(error))
            notice.failure(`Couldn't ${isHidden ? 'hide' : 'show'} ${name}. Try again.`, {
              id: `account-hidden-failed-${account.id}`,
            });
        }
      }}
    />
  );
}

function RemoveLine({
  entry: {account, connection},
  imports,
  transactionCount,
  onRemoved,
}: {
  entry: AccountEntry;
  imports?: BankImportSummary[];
  transactionCount: number | undefined;
  onRemoved: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const imported = isFileConnection(connection);
  const {updateBankAccount, isPending, variables} = useUpdateBankAccount();
  const counts =
    transactionCount === undefined
      ? null
      : {
          transactions: transactionCount,
          imports:
            imports?.filter(
              (summary) =>
                summary.accounts.length > 0 && summary.accounts.every(({id}) => id === account.id),
            ).length ?? null,
        };
  return (
    <div className='grid justify-items-start border-b border-border/60 py-1.5'>
      <Button variant='destructiveGhost' className='-ml-3' onClick={() => setRemoving(true)}>
        <Trash2 aria-hidden='true' />
        {imported ? 'Delete account' : `${removalVerb(connection)} ${connection.aspspName}`}
      </Button>
      {imported ? (
        <RemoveAccountDialog
          account={account}
          connection={connection}
          counts={counts}
          open={removing}
          onOpenChange={setRemoving}
          onRemoved={onRemoved}
          onHideInstead={async () => {
            try {
              await updateBankAccount({
                connectionId: connection.id,
                accountId: account.id,
                isHidden: true,
              });
              setRemoving(false);
              return false;
            } catch (error) {
              return !wasToasted(error);
            }
          }}
          isHiding={isPending && variables?.isHidden !== undefined}
        />
      ) : (
        <RemoveConnectionDialog
          connection={connection}
          open={removing}
          onOpenChange={setRemoving}
          onRemoved={({kept}) => {
            setRemoving(false);
            if (!kept) onRemoved();
          }}
        />
      )}
    </div>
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
  const rows = query.data?.pages[0]?.transactions;
  const list = () => {
    if (query.isPending)
      return (
        <ul aria-label='Loading transactions' className='mt-1 grid'>
          <TileRowsSkeleton count={3} />
        </ul>
      );
    if (!rows)
      return (
        <LoadErrorState
          size='section'
          className='mt-1'
          title="Couldn't load transactions"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      );
    if (rows.length === 0)
      return <p className='mt-1 text-body-small text-muted-foreground'>No transactions yet</p>;
    return (
      <ul className='-mx-4 mt-1 divide-y divide-border/60'>
        {rows.map((transaction) => (
          <li key={transaction.id}>
            <TransactionListRow
              transaction={transaction}
              inset='flush'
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
    <section aria-labelledby='account-transactions-heading' data-testid='account-transactions'>
      <div className='flex min-h-7 items-center justify-between gap-3'>
        <h3 id='account-transactions-heading' className='text-card-title'>
          Transactions
        </h3>
        {rows?.length !== 0 && (
          <TextAction asChild className='-my-1 -mr-2 max-sm:-my-3 pointer-coarse:-my-3'>
            <Link to='/transactions' search={{bankAccountIds: [account.id]}}>
              All
            </Link>
          </TextAction>
        )}
      </div>
      {list()}
    </section>
  );
}

function AccountImports({
  accountId,
  imports,
  stale,
  onImport,
  onOpenImport,
}: {
  accountId: string;
  imports: BankImportSummary[];
  stale: boolean;
  onImport: (event: MouseEvent<HTMLElement>) => void;
  onOpenImport: (summary: BankImportSummary, event: MouseEvent<HTMLElement>) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? imports : imports.slice(0, IMPORTS_SHOWN);
  return (
    <section aria-labelledby='account-imports-heading' data-testid='account-imports'>
      <div className='flex min-h-7 items-center justify-between gap-3'>
        <h3 id='account-imports-heading' className='text-card-title'>
          Imports
        </h3>
        {stale ? (
          <Button variant='tonal' size='sm' className='-my-1' onClick={onImport}>
            <FileUp aria-hidden='true' />
            Import a newer file
          </Button>
        ) : (
          <TextAction className='-my-1 -mr-2 max-sm:-my-3 pointer-coarse:-my-3' onClick={onImport}>
            {imports.length ? 'Import a newer file' : 'Import a file'}
          </TextAction>
        )}
      </div>
      {imports.length === 0 ? (
        <p className='mt-1 text-body-small text-muted-foreground'>No imports yet</p>
      ) : (
        <ul className='mt-1'>
          {shown.map((summary) => (
            <li key={summary.id}>
              <ImportRow
                summary={summary}
                except={accountId}
                onOpen={(event) => onOpenImport(summary, event)}
              />
            </li>
          ))}
          {!all && imports.length > IMPORTS_SHOWN && (
            <li>
              <Button variant='row' className='border-t-0' onClick={() => setAll(true)}>
                Show {imports.length - IMPORTS_SHOWN} more
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
