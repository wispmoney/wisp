import type {BankConnection, BankSyncStatus} from '@wisp/contracts';
import {Check, CircleAlert, Clock3, LoaderCircle} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {type FailureInPlace, GivesWay} from '@/components/core/gives-way';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {RowLine} from '@/components/core/row';
import {RowBones} from '@/components/core/row-bones';
import {StepPage} from '@/components/core/step-page';
import {useGetAllBankConnections} from '@/features/banking/api/use-get-all-bank-connections';
import {
  accountNames,
  besideName,
  lastDigits,
  realAccountNames,
} from '@/features/banking/utils/bank-account-name';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {cn} from '@/utils/cn';
import type {ConnectingBank} from '@/utils/connecting-bank';
import {formatCurrency} from '@/utils/format-currency';
import {areAmountsHidden} from '@/utils/hidden-amounts';

import {CONNECTED_INTRO} from '../utils/returned-words';
import {BankMarkOf, Joined, type StartProps} from './connect-steps';

type Stage = 'done' | 'now' | 'next' | 'failed';

type SyncState = 'reading' | 'received' | 'partly' | 'failed' | 'expired';

const SYNC_STATES: Record<BankSyncStatus, SyncState> = {
  IDLE: 'reading',
  QUEUED: 'reading',
  RUNNING: 'reading',
  SUCCEEDED: 'received',
  PARTIAL: 'partly',
  RATE_LIMITED: 'partly',
  FAILED: 'failed',
  EXPIRED: 'expired',
};

const STAGES: Record<SyncState, readonly (readonly [Stage, string])[]> = {
  reading: [
    ['done', 'Access approved'],
    ['now', 'Getting your balances'],
    ['next', 'Your transactions come next'],
  ],
  received: [
    ['done', 'Access approved'],
    ['done', 'Balances received'],
    ['done', 'Transactions received'],
  ],
  partly: [
    ['done', 'Access approved'],
    ['failed', "Couldn't get everything yet. Wisp tries again on its own."],
  ],
  failed: [
    ['done', 'Access approved'],
    ['failed', "Couldn't get your transactions yet. Wisp tries again on its own."],
  ],
  expired: [['failed', 'Its access ended, so it no longer syncs']],
};

const LIKELY_ROWS = 2;

const STAGE_ICONS: Record<Stage, ReactNode> = {
  done: <Check className='text-action' />,
  now: <LoaderCircle className='text-action motion-safe:animate-spin' />,
  next: <Clock3 className='text-ink-quiet' />,
  failed: <CircleAlert className='text-negative' />,
};

const STAGE_LINE = 'flex min-h-10.5 items-center gap-3 text-copy';

function StageLine({
  stage,
  failure,
  children,
}: {
  stage: Stage;
  failure?: FailureInPlace;
  children: ReactNode;
}) {
  const line = (
    <>
      <span aria-hidden className='shrink-0 [&_svg]:size-glyph [&_svg]:icon-stroke'>
        {STAGE_ICONS[stage]}
      </span>
      {children}
    </>
  );
  return (
    <li className={cn(STAGE_LINE, 'text-ink-soft')}>
      {failure ? (
        <GivesWay failure={failure} className='w-full'>
          <span className='flex items-center gap-3'>{line}</span>
        </GivesWay>
      ) : (
        line
      )}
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
  originName,
  onDone,
  onReconnect,
  isStarting,
  failed,
  failure: startFailure,
}: StartProps & {
  bank: ConnectingBank | null;
  failed: boolean;
  originName: string;
  onDone: () => void;
  onReconnect: (bank: ConnectingBank) => void;
}) {
  const {bankConnections, isLoadedThisPage, ...read} = useGetAllBankConnections({
    isIncomplete: (connections, isLoadedThisPage) =>
      !isLoadedThisPage || newestOf(connections, bank) === undefined,
  });
  const failure = useHeldFailure({
    ...read,
    data: isLoadedThisPage ? bankConnections : undefined,
  });
  const connection = isLoadedThisPage ? newestOf(bankConnections ?? [], bank) : undefined;
  const state = connection ? SYNC_STATES[connection.syncStatus] : 'reading';
  const name = bank?.name ?? connection?.aspspName ?? 'Your bank';
  const shownBank =
    bank ?? (connection ? {name: connection.aspspName, country: connection.aspspCountry} : null);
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
  const isReading = state === 'reading';
  const outcome = state === 'expired' ? {title: `Reconnect ${name}`} : done;
  const rows = connection ? accountRows(connection) : [];
  const roomLeft = connection && beganUnknown ? LIKELY_ROWS - rows.length : 0;
  return (
    <StepPage
      kicker='Bank sync'
      art={<Joined bank={shownBank} />}
      {...(isReading ? reading : outcome)}
      room={[reading, done]}
      holdsFoot
      foot={
        <Button locked={isStarting} onClick={onDone}>
          {originName === 'Home' ? 'Go to Home' : `Back to ${originName}`}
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
                      value={balance ?? (isReading ? <WordBone className='w-18' /> : '')}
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
          {isLoadedThisPage ? (
            <ul role='status' className='mt-5'>
              {STAGES[state].map(([stage, words]) => (
                <StageLine
                  key={words}
                  stage={stage}
                  failure={state === 'expired' ? startFailure : undefined}
                >
                  {words}
                </StageLine>
              ))}
            </ul>
          ) : (
            <StageBones />
          )}
          {state === 'expired' && shownBank && (
            <Button
              variant='soft'
              className='mt-2 self-start'
              busy={isStarting}
              busyLabel='Starting…'
              failed={failed}
              onClick={() => onReconnect(shownBank)}
            >
              Reconnect
            </Button>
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
        <RowBones key={index} count={1} largeMark />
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

function accountRows({bankAccounts}: BankConnection) {
  const names = accountNames(realAccountNames(bankAccounts), areAmountsHidden());
  return bankAccounts.map((account) => ({
    id: account.id,
    title: names.get(account.id),
    digits: besideName(names.get(account.id) ?? '', [lastDigits(account)]),
    balance:
      account.currentBalanceAmount === null
        ? null
        : formatCurrency(Number(account.currentBalanceAmount), account.currency),
  }));
}
