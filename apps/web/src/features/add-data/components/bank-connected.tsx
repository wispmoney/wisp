import type {BankConnection} from '@wisp/contracts';
import {Check, CircleAlert, Clock3, LoaderCircle} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {StepPage} from '@/components/core/step-page';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {accountNames} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {isOnFirstFetch} from '@/features/banking/utils/first-fetch';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {getCurrencyFormatter} from '@/utils/format-currency';

import type {ConnectingBank} from '../use-add-data';
import {BankMarkOf, Joined} from './connect-steps';

type Stage = 'done' | 'now' | 'next' | 'failed';

const STAGE_ICONS: Record<Stage, ReactNode> = {
  done: <Check className='text-action' />,
  now: <LoaderCircle className='text-action motion-safe:animate-spin' />,
  next: <Clock3 className='text-ink-quiet' />,
  failed: <CircleAlert className='text-negative' />,
};

function StageLine({stage, children}: {stage: Stage; children: ReactNode}) {
  return (
    <li className='flex min-h-10.5 items-center gap-3 text-copy text-ink-soft'>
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
  const {bankConnections, ...read} = useGetAllBankConnections();
  const failure = useHeldFailure(read, !bankConnections);
  const connection = bankConnections && newestOf(bankConnections, bank);
  const isReading = connection ? isOnFirstFetch(connection) : !bankConnections;
  const isStuck = !isReading && connection?.lastSyncedAt === null;
  const name = bank?.name ?? connection?.aspspName ?? 'Your bank';
  const shownBank =
    bank ?? (connection ? {name: connection.aspspName, country: connection.aspspCountry} : null);
  const isRead = !isReading && !isStuck;
  return (
    <StepPage
      kicker='Bank sync'
      art={<Joined bank={shownBank} />}
      title={isReading ? 'Reading your accounts' : `${name} connected`}
      intro={
        isReading
          ? 'This can take a few minutes. You can go to Home, which fills in as transactions arrive.'
          : 'New transactions arrive by themselves from now on.'
      }
      foot={
        <Button onClick={onDone}>{place === 'Home' ? 'Go to Home' : `Back to ${place}`}</Button>
      }
    >
      {failure && <FailedLoad title="Couldn't load your accounts" failure={failure} />}
      {!failure && !connection && <RowBones count={2} />}
      {connection && (
        <>
          <ul aria-label='Accounts' className='divide-y divide-rule'>
            {accountRows(connection).map(({id, title, balance}) => (
              <li key={id}>
                <RowLine
                  leading={<BankMarkOf bank={shownBank} />}
                  title={title}
                  value={balance ?? (isRead ? '' : <WordBone className='w-18' />)}
                />
              </li>
            ))}
          </ul>
          <ul role='status' className='mt-5'>
            <StageLine stage='done'>Access approved</StageLine>
            <Stages connection={connection} isRead={isRead} isStuck={isStuck} />
          </ul>
        </>
      )}
    </StepPage>
  );
}

function Stages({
  connection,
  isRead,
  isStuck,
}: {
  connection: BankConnection;
  isRead: boolean;
  isStuck: boolean;
}) {
  const hasBalances =
    isRead || connection.bankAccounts.some(({currentBalanceAmount}) => currentBalanceAmount);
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
      <StageLine stage={transactionStage(isRead, hasBalances)}>
        {isRead ? 'Transactions received' : 'Getting your transactions'}
      </StageLine>
    </>
  );
}

function transactionStage(isRead: boolean, hasBalances: boolean): Stage {
  if (isRead) return 'done';
  return hasBalances ? 'now' : 'next';
}

function accountRows({bankAccounts}: BankConnection) {
  const names = accountNames(bankAccounts);
  return bankAccounts.map((account) => ({
    id: account.id,
    title: names.get(account.id),
    balance:
      account.currentBalanceAmount === null
        ? null
        : getCurrencyFormatter(account.currency).format(Number(account.currentBalanceAmount)),
  }));
}
