import type {BankConnection} from '@wisp/contracts';
import {Check, CircleAlert, Clock3, LoaderCircle} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {StepPage} from '@/components/core/step-page';
import {
  useConnectionsLoadedThisPage,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {accountNames, besideName, lastDigits} from '@/features/banking/utils/bank-account-name';
import {isFileConnection, isSyncInProgress} from '@/features/banking/utils/bank-sync-status';
import {isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import type {ConnectingBank} from '@/utils/connecting-bank';
import {getCurrencyFormatter} from '@/utils/format-currency';

import {CONNECTED_INTRO} from '../utils/returned-words';
import {BankMarkOf, Joined} from './connect-steps';

type Stage = 'done' | 'now' | 'next' | 'failed';

const LIKELY_ROWS = 2;
const TRANSACTIONS = {
  done: 'Transactions received',
  now: 'Getting your transactions',
  next: 'Your transactions come next',
} as const;

const STAGE_ICONS: Record<Stage, ReactNode> = {
  done: <Check className='text-action' />,
  now: <LoaderCircle className='text-action motion-safe:animate-spin' />,
  next: <Clock3 className='text-ink-quiet' />,
  failed: <CircleAlert className='text-negative' />,
};

const STAGE_LINE = 'flex min-h-10.5 items-center gap-3 text-copy';

function StageLine({stage, children}: {stage: Stage; children: ReactNode}) {
  return (
    <li className={cn(STAGE_LINE, 'text-ink-soft')}>
      <span aria-hidden className='shrink-0 [&_svg]:size-glyph [&_svg]:icon-stroke'>
        {STAGE_ICONS[stage]}
      </span>
      {children}
    </li>
  );
}

function newestOf(connections: readonly BankConnection[], bank: ConnectingBank | null) {
  return connections
    .filter(
      (connection) =>
        !isFileConnection(connection) &&
        (!bank || (connection.aspspName === bank.name && connection.aspspCountry === bank.country)),
    )
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
}

export function BankConnected({
  bank,
  place,
  onDone,
}: {
  bank: ConnectingBank | null;
  place: string;
  onDone: () => void;
}) {
  const {bankConnections, ...read} = useGetAllBankConnections({
    isIncomplete: (connections, isLoadedNow) =>
      !isLoadedNow || newestOf(connections, bank) === undefined,
  });
  const isNew = useConnectionsLoadedThisPage();
  const failure = useHeldFailure(read, !bankConnections);
  const connection = isNew && bankConnections ? newestOf(bankConnections, bank) : undefined;
  const isReading = !connection || isOnFirstFetch(connection) || isSyncInProgress(connection);
  const isStuck = !isReading && connection.lastSyncedAt === null;
  const name = bank?.name ?? connection?.aspspName ?? 'Your bank';
  const shownBank =
    bank ?? (connection ? {name: connection.aspspName, country: connection.aspspCountry} : null);
  const isUnknown = !bankConnections && !failure;
  const isRead = !isReading && !isStuck;
  const [beganUnknown] = useState(!connection);
  const reading = {
    title: 'Reading your accounts',
    intro:
      'This can take a few minutes. You can go to Home, which fills in as transactions arrive.',
  };
  const done = {
    title: `${name} connected`,
    intro: CONNECTED_INTRO,
  };
  const rows = connection ? accountRows(connection) : [];
  const roomLeft = connection && beganUnknown ? LIKELY_ROWS - rows.length : 0;
  return (
    <StepPage
      kicker='Bank sync'
      art={<Joined bank={shownBank} />}
      {...(isReading ? reading : done)}
      room={isReading ? done : reading}
      foot={
        <Button onClick={onDone} className={isUnknown ? 'invisible' : undefined}>
          {place === 'Home' ? 'Go to Home' : `Back to ${place}`}
        </Button>
      }
    >
      {failure && <FailedLoad title="Couldn't load your accounts" failure={failure} />}
      {!failure && (
        <>
          <div className='divide-y divide-transparent'>
            {rows.length > 0 && (
              <ul aria-label='Accounts' className='divide-y divide-rule'>
                {rows.map(({id, title, digits, balance}) => (
                  <li key={id}>
                    <RowLine
                      leading={<BankMarkOf bank={shownBank} />}
                      title={title}
                      detail={digits}
                      value={balance ?? (isRead ? '' : <WordBone className='w-18' />)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {!connection && <RowRoom count={LIKELY_ROWS} />}
            {roomLeft > 0 && (
              <div className='invisible'>
                <RowRoom count={roomLeft} />
              </div>
            )}
          </div>
          {bankConnections ? (
            <ul role='status' className='mt-5'>
              <StageLine stage='done'>Access approved</StageLine>
              <Stages connection={connection} isRead={isRead} isStuck={isStuck} />
            </ul>
          ) : (
            <StageBones />
          )}
        </>
      )}
    </StepPage>
  );
}

function RowRoom({count}: {count: number}) {
  return (
    <div className='divide-y divide-transparent'>
      {Array.from({length: count}, (_, index) => (
        <RowBones key={index} count={1} />
      ))}
    </div>
  );
}

function StageBones() {
  return (
    <div aria-hidden className='mt-5'>
      {['w-28', 'w-36', 'w-44'].map((width) => (
        <div key={width} className={STAGE_LINE}>
          <LineBone className='size-glyph' />
          <WordBone className={width} />
        </div>
      ))}
    </div>
  );
}

function Stages({
  connection,
  isRead,
  isStuck,
}: {
  connection: BankConnection | undefined;
  isRead: boolean;
  isStuck: boolean;
}) {
  const hasBalances =
    isRead ||
    connection?.bankAccounts.some(({currentBalanceAmount}) => currentBalanceAmount !== null) ===
      true;
  const stage = transactionStage(isRead, hasBalances);
  if (isStuck)
    return (
      <StageLine stage='failed'>
        Couldn&apos;t get your transactions yet. Wisp tries again by itself.
      </StageLine>
    );
  return (
    <>
      <StageLine stage={hasBalances ? 'done' : 'now'}>
        {hasBalances ? 'Balances received' : 'Getting your balances'}
      </StageLine>
      <StageLine stage={stage}>{TRANSACTIONS[stage]}</StageLine>
    </>
  );
}

function transactionStage(isRead: boolean, hasBalances: boolean) {
  if (isRead) return 'done';
  return hasBalances ? 'now' : 'next';
}

function accountRows({bankAccounts}: BankConnection) {
  const names = accountNames(bankAccounts);
  return bankAccounts.map((account) => ({
    id: account.id,
    title: names.get(account.id),
    digits: besideName(names.get(account.id) ?? '', [lastDigits(account)]),
    balance:
      account.currentBalanceAmount === null
        ? null
        : getCurrencyFormatter(account.currency).format(Number(account.currentBalanceAmount)),
  }));
}
