import type {BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {CircleAlert, Clock, EyeOff, FileUp, Landmark, RefreshCw} from 'lucide-react';
import {type MouseEvent, type ReactNode, type Ref, useId, useState} from 'react';

import {PageHeader} from '@/components/shared/layout/page-header';
import {PINNED_LABEL, PINNED_LIST} from '@/components/shared/layout/pinned-list';
import {LoadErrorState, StateMessage} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {ACCOUNT_TILE, AccountTypeIcon} from '@/features/banking/components/account-tiles';
import {BankLogo} from '@/features/banking/components/bank-logo';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {
  isConnectedBank,
  isFileConnection,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';
import {Bone, TextBone} from '@/features/dashboard/components/loading';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {type BankArtworkLookup, useBankArtwork} from '../api/use-bank-artwork';
import {useConnectBank} from '../api/use-connect-bank';
import {
  type AccountFreshness,
  accountFreshness,
  connectionProblem,
} from '../utils/account-freshness';
import {
  type AccountEntry,
  type BankGroup,
  type Money,
  accountBalance,
  groupAccounts,
} from '../utils/account-groups';
import {UNKNOWN_BANK, accountDetail} from '../utils/account-labels';
import type {BalanceRange} from '../utils/balance-range';
import {TotalSection} from './account-charts';
import {JoinReviewLine} from './account-join-dialog';
import {BankLine, BankLineButton} from './bank-line';

const money = (value: Money) => formatCurrency(value.amount, value.currency);
const ATTENTION_ID = 'accounts-attention';
const BANK_HEADING =
  'flex min-h-11 items-center gap-2.5 border-b border-border/60 px-(--page-inset) text-body-small';
const ACCOUNT_ROW_GRID =
  'min-h-16 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-(--page-inset) py-2 @max-[17rem]:grid-cols-[auto_minmax(0,1fr)] @2xl:min-h-12 @2xl:grid-cols-[auto_minmax(0,3fr)_minmax(0,3fr)_10rem]';

export function AccountsHeader({
  attention,
  total,
  showTotal,
}: {
  attention: number;
  /** Today's total across all accounts, when it adds up. */
  total: Money | null;
  /** The total's own figure has scrolled under the row. */
  showTotal: boolean;
}) {
  return (
    <PageHeader pinned>
      <h1 className='min-w-0 truncate text-page-title'>Accounts</h1>
      {attention > 0 && (
        <Button
          variant='quiet'
          className='shrink-0'
          data-testid='accounts-attention-count'
          onClick={() =>
            document.getElementById(ATTENTION_ID)?.scrollIntoView({
              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
              block: 'start',
            })
          }
        >
          <CircleAlert aria-hidden='true' className='text-warning' />
          <span>
            {attention}
            <span className='max-sm:sr-only'>
              {attention === 1 ? ' bank needs attention' : ' banks need attention'}
            </span>
          </span>
        </Button>
      )}
      {/* Today's total, drawn as generated content so the page's text holds the figure once. */}
      {total && (
        <span
          aria-hidden='true'
          data-shown={showTotal || undefined}
          data-total={money(total)}
          data-testid='accounts-header-total'
          className='pointer-events-none ml-auto shrink-0 numeric text-body text-muted-foreground opacity-0 transition-opacity duration-200 not-lg:hidden after:content-[attr(data-total)] data-shown:opacity-100 motion-reduce:transition-none [@media(max-height:30rem)]:hidden'
        />
      )}
    </PageHeader>
  );
}

export function AccountsList({
  connections,
  isPending,
  isError,
  error,
  onRetry,
  coveredThrough,
  bankSync,
  now,
  openId,
  onOpen,
  onImport,
  candidates,
  onReview,
  empty,
  range,
  onRange,
  totalRef,
}: {
  connections: BankConnection[];
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => unknown;
  /** Each account's last covered day; undefined while Data coverage is not known. */
  coveredThrough: (accountId: string) => string | null | undefined;
  bankSync: boolean;
  now: number;
  openId: string | undefined;
  onOpen: (accountId: string) => void;
  /** Statement files can be imported: a stale imported bank offers a newer file. */
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  candidates: BankAccountJoinCandidate[];
  onReview: (connectionId: string) => void;
  empty: ReactNode;
  range: BalanceRange;
  onRange: (range: BalanceRange) => void;
  totalRef?: Ref<HTMLParagraphElement>;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const artwork = useBankArtwork(
    connections.flatMap((connection) =>
      isFileConnection(connection)
        ? connection.bankAccounts.map(({bankName}) => bankName)
        : [connection.aspspName],
    ),
  );

  // The total stays the same component from loading to loaded, so a point pinned on its line or focus on its range
  // picker outlasts the list's arrival.
  if (isPending)
    return (
      <div className='@container grid grid-cols-1'>
        <TotalSection total={undefined} range={range} onRange={onRange} />
        <AccountsSkeleton />
      </div>
    );
  if (isError)
    return <LoadErrorState title="Couldn't load accounts" error={error} onRetry={onRetry} />;

  const {groups, total, hidden} = groupAccounts(connections, now, bankSync, {showHidden});
  if (groups.length === 0 && hidden.length === 0) return empty;
  const synced = connections.filter((connection) => !isFileConnection(connection));
  // Bank sync given back after it was taken away: every bank's access ended with it.
  const allEnded =
    bankSync &&
    synced.length > 0 &&
    synced.every(
      (connection) => isReauthorizationRequired(connection) || !isConnectedBank(connection),
    );
  const firstTroubled = groups.find(
    (group) => group.connection && connectionProblem(group.connection, now, bankSync),
  );

  return (
    <div className='@container grid grid-cols-1' data-testid='accounts-overview'>
      <TotalSection total={total} range={range} onRange={onRange} figureRef={totalRef} />
      {allEnded && (
        <Alert className='mt-6' data-testid='accounts-reconnect-all'>
          <Clock aria-hidden='true' />
          <AlertTitle>
            {synced.length === 1
              ? 'Reconnect your bank to sync it again.'
              : 'Reconnect your banks to sync them again.'}
          </AlertTitle>
        </Alert>
      )}
      <div
        data-pinned-list='bank'
        className={cn('-mx-(--page-inset) mt-8 grid grid-cols-1 gap-6 max-sm:mt-6', PINNED_LIST)}
      >
        {groups.map((group) => (
          <BankSection
            key={group.key}
            group={group}
            id={group === firstTroubled ? ATTENTION_ID : undefined}
            artwork={artwork}
            coveredThrough={coveredThrough}
            bankSync={bankSync}
            now={now}
            openId={openId}
            onOpen={onOpen}
            onImport={onImport}
            candidates={
              group.connection
                ? candidates.filter(
                    ({syncedConnectionId}) => syncedConnectionId === group.connection!.id,
                  )
                : []
            }
            onReview={onReview}
          />
        ))}
        {hidden.length > 0 && !showHidden && (
          <TextAction
            className='ml-2 justify-self-start'
            onClick={() => setShowHidden(true)}
            data-testid='accounts-show-hidden'
          >
            <EyeOff aria-hidden='true' />
            Show {hidden.length} hidden
          </TextAction>
        )}
      </div>
    </div>
  );
}

function BankSection({
  group,
  id,
  artwork,
  coveredThrough,
  bankSync,
  now,
  openId,
  onOpen,
  onImport,
  candidates,
  onReview,
}: {
  group: BankGroup;
  id?: string;
  artwork: BankArtworkLookup;
  coveredThrough: (accountId: string) => string | null | undefined;
  bankSync: boolean;
  now: number;
  openId: string | undefined;
  onOpen: (accountId: string) => void;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  candidates: BankAccountJoinCandidate[];
  onReview: (connectionId: string) => void;
}) {
  const {reconnect, isStarting} = useConnectBank();
  const {connection} = group;
  const headingId = useId();
  const freshness = (entry: AccountEntry) =>
    accountFreshness({
      connection: entry.connection,
      coveredThrough: coveredThrough(entry.account.id),
      now,
      bankSync,
      besideSync: !!connection,
    });
  const imported = group.accounts.filter((entry) => isFileConnection(entry.connection));
  const importedLabels = new Set(imported.map((entry) => freshness(entry).label));
  const bankFreshness = (): AccountFreshness | null => {
    if (connection)
      return accountFreshness({
        connection,
        coveredThrough: coveredThrough(connection.bankAccounts[0]?.id ?? ''),
        now,
        bankSync,
      });
    return importedLabels.size === 1 ? freshness(imported[0]) : null;
  };
  const headingFreshness = bankFreshness();
  const problem = connection && connectionProblem(connection, now, bankSync);
  const stalest = connection
    ? undefined
    : imported
        .filter((entry) => freshness(entry).tone === 'warning')
        .sort((a, b) =>
          (coveredThrough(a.account.id) ?? '').localeCompare(coveredThrough(b.account.id) ?? ''),
        )[0];
  const stale = stalest && freshness(stalest);
  const line = problem ?? stale;
  const rowLabel = (entry: AccountEntry) => {
    if (!isFileConnection(entry.connection) || (!connection && headingFreshness)) return null;
    return freshness(entry);
  };

  return (
    // The scroll padding keeps room for the heading; taking its height back lands the heading at its pinned place.
    <section
      aria-labelledby={headingId}
      id={id}
      data-testid={`bank-group-${group.key}`}
      className='-scroll-mt-11'
    >
      <div className={cn(BANK_HEADING, PINNED_LABEL)}>
        <BankMark group={group} artwork={artwork} />
        <h2 id={headingId} className='min-w-0 truncate text-body font-medium'>
          {group.name ?? UNKNOWN_BANK}
        </h2>
        {headingFreshness && !line && (
          <span
            data-testid='account-freshness'
            data-tone={headingFreshness.tone}
            className='max-w-[55%] shrink-0 text-muted-foreground data-[tone=warning]:text-warning'
          >
            {headingFreshness.label}
          </span>
        )}
        {group.total && group.accounts.length > 1 && (
          <span className='ml-auto shrink-0 numeric text-muted-foreground'>
            {money(group.total)}
          </span>
        )}
      </div>
      {line && (
        <BankLine
          data-testid='bank-problem'
          icon={<CircleAlert aria-hidden='true' className='size-4 shrink-0 text-warning' />}
          action={
            (problem?.action === 'reconnect' && connection && (
              <BankLineButton disabled={isStarting} onClick={() => void reconnect(connection)}>
                <RefreshCw aria-hidden='true' />
                {isStarting ? 'Starting…' : 'Reconnect'}
              </BankLineButton>
            )) ||
            (!problem && onImport && (
              <BankLineButton onClick={onImport}>
                <FileUp aria-hidden='true' />
                Import a newer file
              </BankLineButton>
            ))
          }
        >
          <span className='text-warning'>{line.label}</span>
          {line.detail && (
            <span className='text-muted-foreground max-sm:hidden'> · {line.detail}</span>
          )}
        </BankLine>
      )}
      {connection && candidates.length > 0 && (
        <JoinReviewLine
          count={new Set(candidates.map(({importedAccountId}) => importedAccountId)).size}
          onReview={() => onReview(connection.id)}
        />
      )}
      {group.accounts.length > 0 && (
        <ul className='divide-y divide-border/60 border-b border-border/60'>
          {group.accounts.map((entry) => (
            <li key={entry.account.id}>
              <AccountRow
                entry={entry}
                label={rowLabel(entry)}
                open={openId === entry.account.id}
                onOpen={onOpen}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BankMark({group, artwork}: {group: BankGroup; artwork: BankArtworkLookup}) {
  if (!group.name)
    return (
      <span aria-hidden='true' className={cn(ACCOUNT_TILE, 'size-7 rounded-md [&_svg]:size-4')}>
        <Landmark />
      </span>
    );
  return (
    <BankLogo
      bank={{name: group.name, ...artwork(group.name, group.connection)}}
      className='size-7 rounded-md text-caption shadow-none'
      imageClassName='p-0.5'
      testId='account-bank-logo'
    />
  );
}

function AccountRow({
  entry: {account, connection},
  label,
  open,
  onOpen,
}: {
  entry: AccountEntry;
  /** An imported account's own source line, where the bank's heading does not say it. */
  label: AccountFreshness | null;
  open: boolean;
  onOpen: (accountId: string) => void;
}) {
  const detail = account.isHidden ? 'Hidden' : accountDetail(account);
  const subline = (
    <>
      {detail}
      {label && (
        <>
          {' · '}
          <span
            data-testid='row-freshness'
            data-tone={label.tone}
            className={cn(label.tone === 'warning' && 'text-warning')}
          >
            {label.label}
          </span>
        </>
      )}
    </>
  );
  return (
    <button
      type='button'
      onClick={() => onOpen(account.id)}
      aria-current={open || undefined}
      data-testid={`account-row-${account.id}`}
      className={cn(
        ACCOUNT_ROW_GRID,
        'grid w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        open ? 'wash-selection hover:wash-selection-hover' : 'hover:wash-hover',
        account.isHidden && 'text-muted-foreground',
      )}
    >
      <span aria-hidden='true' className={cn(ACCOUNT_TILE, '@2xl:size-7 @2xl:[&_svg]:size-3.5')}>
        <AccountTypeIcon type={account.cashAccountType} />
      </span>
      <span className='min-w-0'>
        <span className='block truncate text-body'>{accountName(account)}</span>
        <span className='block truncate text-body-small text-muted-foreground @2xl:hidden'>
          {subline}
        </span>
      </span>
      <span className='hidden truncate text-body-small text-muted-foreground @2xl:block'>
        {subline}
      </span>
      <Balance entry={{account, connection}} />
    </button>
  );
}

function Balance({entry: {account, connection}}: {entry: AccountEntry}) {
  const balance = accountBalance(account);
  const converted =
    balance &&
    balance.amount !== 0 &&
    connection.baseCurrency &&
    account.currency !== connection.baseCurrency &&
    account.currentBalanceInBaseCurrency
      ? formatCurrency(Number(account.currentBalanceInBaseCurrency), connection.baseCurrency)
      : null;
  return (
    <span className='flex flex-col items-end text-right @max-[17rem]:col-span-full'>
      <span className='numeric text-body whitespace-nowrap'>{balance ? money(balance) : '—'}</span>
      {converted && (
        <span className='numeric text-body-small whitespace-nowrap text-muted-foreground'>
          ≈ {converted}
        </span>
      )}
    </span>
  );
}

function AccountsSkeleton() {
  return (
    <div
      role='status'
      aria-label='Loading accounts'
      className='-mx-(--page-inset) mt-8 max-sm:mt-6'
    >
      <div aria-hidden='true'>
        <div className={BANK_HEADING}>
          <Bone className='size-7 rounded-md' />
          <span className='text-body'>
            <TextBone className='w-[6em]' />
          </span>
        </div>
        <ul className='divide-y divide-border/60 border-b border-border/60'>
          {Array.from({length: 2}, (_, index) => (
            <li key={index}>
              <div className={cn(ACCOUNT_ROW_GRID, 'grid')}>
                <Bone className='size-9 rounded-full @2xl:size-7' />
                <span className='min-w-0'>
                  <span className='block text-body'>
                    <TextBone className='w-[9em]' />
                  </span>
                  <span className='block text-body-small @2xl:hidden'>
                    <TextBone className='w-[6em]' />
                  </span>
                </span>
                <span className='hidden text-body-small @2xl:block'>
                  <TextBone className='w-[6em]' />
                </span>
                <span className='text-right text-body @max-[17rem]:col-span-full'>
                  <TextBone className='w-[4em]' />
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** No accounts yet: Import a file without bank sync; Connect a bank, and Import a file where it is on, with it. */
export function AccountsEmpty({
  bankSync,
  importOn,
  connectButton,
  onImport,
}: {
  bankSync: boolean;
  importOn: boolean;
  connectButton: ReactNode;
  onImport: (event: MouseEvent<HTMLElement>) => void;
}) {
  const description = () => {
    if (!bankSync) return 'Import a statement file from your bank to see its accounts here.';
    if (importOn)
      return 'Connect a bank to keep its accounts up to date, or import statement files.';
    return 'Connect a bank to bring its accounts in.';
  };
  return (
    <StateMessage icon={Landmark} title='No accounts yet' description={description()}>
      {bankSync && connectButton}
      {(!bankSync || importOn) && (
        <Button variant={bankSync ? 'outline' : 'default'} onClick={onImport}>
          <FileUp aria-hidden='true' />
          Import a file
        </Button>
      )}
    </StateMessage>
  );
}
