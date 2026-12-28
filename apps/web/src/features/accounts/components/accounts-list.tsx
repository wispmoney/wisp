import {type BankAccountJoinCandidate, type BankConnection, UNKNOWN_BANK} from '@wisp/contracts';
import {CircleAlert, Clock, EyeOff, FileUp, RefreshCw} from 'lucide-react';
import {
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useId,
  useState,
} from 'react';

import {PageHeader} from '@/components/shared/layout/page-header';
import {PINNED_LABEL, PINNED_LIST} from '@/components/shared/layout/pinned-list';
import {Bone, TextBone} from '@/components/shared/loading';
import {LoadErrorState} from '@/components/shared/state-message';
import {TextAction} from '@/components/shared/text-action';
import {Alert, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {AddDataButton} from '@/features/add-data/components/add-data-button';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {type BankArtworkLookup, useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {ACCOUNT_TILE, AccountTypeIcon} from '@/features/banking/components/account-tiles';
import {BankMark} from '@/features/banking/components/bank-mark';
import {
  type AccountFreshness,
  accountFreshness,
  connectionProblem,
} from '@/features/banking/utils/account-freshness';
import {
  type AccountEntry,
  type BankGroup,
  type Money,
  accountBalance,
  groupAccounts,
} from '@/features/banking/utils/account-groups';
import {
  isConnectedBank,
  isFileConnection,
  isReauthorizationRequired,
} from '@/features/banking/utils/bank-sync-status';
import {failedFirstFetch} from '@/features/banking/utils/first-fetch';
import {cn} from '@/utils/cn';
import {formatCurrency} from '@/utils/format-currency';

import {accountDetail} from '../utils/account-labels';
import {TotalSection} from './account-charts';
import {JoinReviewLine} from './account-join-dialog';
import {BankLine, BankLineButton} from './bank-line';

type LineOfTotal = Pick<ComponentProps<typeof TotalSection>, 'range' | 'onRange' | 'pickedDay'>;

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
  total: Money | null;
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
      <div className='ml-auto flex items-center gap-2'>
        <AddDataButton />
        {total && (
          <span
            aria-hidden='true'
            data-shown={showTotal || undefined}
            data-total={money(total)}
            data-testid='accounts-header-total'
            className='pointer-events-none shrink-0 numeric text-body text-muted-foreground opacity-0 transition-opacity duration-200 not-lg:hidden after:content-[attr(data-total)] data-shown:opacity-100 motion-reduce:transition-none [@media(max-height:30rem)]:hidden'
          />
        )}
      </div>
    </PageHeader>
  );
}

export function AccountsList({
  connections,
  isPending,
  waitsForMessage,
  isAsking,
  recalculating,
  failure,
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
  awaitsCoverage,
  line,
  totalRef,
}: {
  connections: BankConnection[];
  isPending: boolean;
  waitsForMessage: boolean;
  isAsking: boolean;
  recalculating: boolean;
  failure: ReactNode;
  isError: boolean;
  error: unknown;
  onRetry: () => unknown;
  coveredThrough: (accountId: string) => string | null | undefined;
  bankSync: boolean;
  now: number;
  openId: string | undefined;
  onOpen: (accountId: string) => void;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  candidates: BankAccountJoinCandidate[];
  onReview: (connectionId: string) => void;
  awaitsCoverage: boolean;
  line: LineOfTotal;
  totalRef?: Ref<HTMLDivElement>;
}) {
  const [showHidden, setShowHidden] = useState(false);
  const artwork = useBankArtwork(
    connections.flatMap((connection) =>
      isFileConnection(connection)
        ? connection.bankAccounts.map(({bankName}) => bankName)
        : [connection.aspspName],
    ),
  );

  if (isPending)
    return (
      <AccountsFrame
        waitsForMessage={waitsForMessage}
        connections={undefined}
        total={undefined}
        {...line}
      >
        <AccountsSkeleton />
      </AccountsFrame>
    );
  if (isError)
    return <LoadErrorState title="Couldn't load accounts" error={error} onRetry={onRetry} />;

  const {groups, total, hidden} = groupAccounts(connections, now, bankSync, {showHidden});
  const synced = connections.filter((connection) => !isFileConnection(connection));
  const asksToReconnect =
    bankSync &&
    !(failure && synced.every(failedFirstFetch)) &&
    synced.length > 0 &&
    synced.every(
      (connection) => isReauthorizationRequired(connection) || !isConnectedBank(connection),
    );
  const firstTroubled = groups.find(
    (group) => group.connection && connectionProblem(group.connection, now, bankSync),
  );

  const frame = {
    sweeps: recalculating,
    hasTotal: !isAsking || total !== null,
    connections,
    total: recalculating ? (total ?? undefined) : total,
    figureRef: totalRef,
    ...line,
  };
  if (awaitsCoverage)
    return (
      <AccountsFrame {...frame}>
        <AccountsSkeleton />
      </AccountsFrame>
    );

  return (
    <AccountsFrame {...frame}>
      {failure && <div className='mt-6'>{failure}</div>}
      {asksToReconnect && (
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
    </AccountsFrame>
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
    <section
      aria-labelledby={headingId}
      id={id}
      data-testid={`bank-group-${group.key}`}
      className='-scroll-mt-11'
    >
      <div className={cn(BANK_HEADING, PINNED_LABEL)}>
        <BankMark name={group.name} artwork={artwork(group.name, group.connection)} />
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

function AccountRow({
  entry: {account, connection},
  label,
  open,
  onOpen,
}: {
  entry: AccountEntry;
  label: AccountFreshness | null;
  open: boolean;
  onOpen: (accountId: string) => void;
}) {
  const name = useAccountName()(account);
  const detail = account.isHidden ? 'Hidden' : accountDetail(account, name);
  const subline = (
    <>
      {detail}
      {label && (
        <>
          {detail && ' · '}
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
        <span className='block truncate text-body'>{name}</span>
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

function AccountsFrame({
  sweeps = false,
  waitsForMessage = false,
  hasTotal = true,
  children,
  ...total
}: ComponentProps<typeof TotalSection> & {
  sweeps?: boolean;
  waitsForMessage?: boolean;
  hasTotal?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-sweeps={sweeps || undefined}
      className={cn('@container grid grid-cols-1', waitsForMessage && 'only-bones')}
    >
      {hasTotal && <TotalSection {...total} />}
      {children}
    </div>
  );
}

export function AccountsBones(line: LineOfTotal) {
  return (
    <AccountsFrame connections={undefined} total={undefined} {...line}>
      <AccountsSkeleton />
    </AccountsFrame>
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
