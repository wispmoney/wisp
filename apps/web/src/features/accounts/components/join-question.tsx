import {useQuery} from '@tanstack/react-query';
import type {BankAccount, BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {Checkbox} from '@/components/core/checkbox';
import {ChoiceRows} from '@/components/core/choice-rows';
import {FailedLoad} from '@/components/core/failed-load';
import {FailureAboveButton} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer, type LayerProps} from '@/components/core/layer';
import {CommitButton} from '@/components/shared/commit-button';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {
  bankConnectionsQueryOptions,
  useGetAllBankConnections,
} from '@/features/banking/api/use-get-all-bank-connections';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {useFailureReport} from '@/hooks/use-failure-report';
import {useFreshAnswer} from '@/hooks/use-fresh-answer';
import {errorCode} from '@/utils/api';
import {cn} from '@/utils/cn';
import {countLabel} from '@/utils/count-label';
import {datedRangeLabel} from '@/utils/day-labels';
import {DOT, dotted} from '@/utils/dotted';
import {localDate} from '@/utils/month';

import {useJoinAccounts} from '../api/use-join-accounts';
import {joinCandidatesQueryOptions} from '../api/use-join-candidates';
import {
  type JoinChoices,
  type JoinEntry,
  chosenIn,
  joinAnswer,
  joinEntries,
} from '../utils/join-choices';
import {
  JOIN_FAILED,
  JOIN_QUESTION,
  JOIN_UNAVAILABLE,
  KEEP_APART_FAILED,
  SYNC_RUNNING,
} from '../utils/join-copy';

const APART = 'apart';
const ASKED_ONCE = "You won't be asked again.";

type JoinQuestionProps = Pick<LayerProps, 'panel' | 'opener' | 'onClose'> & {
  connection: BankConnection | undefined;
  candidates: BankAccountJoinCandidate[];
  connections: BankConnection[];
};

export function JoinQuestion({connection, candidates, connections, ...props}: JoinQuestionProps) {
  const open = connection !== undefined && candidates.length > 0;
  const [shown, setShown] = useState({connection, candidates, connections, open, visit: 0});
  const isAnotherBank = connection?.id !== shown.connection?.id;
  const isStale =
    connection !== shown.connection ||
    connections !== shown.connections ||
    candidates.length !== shown.candidates.length ||
    candidates.some((one, index) => one !== shown.candidates[index]);
  if (open !== shown.open || (open && isStale))
    setShown({
      ...(open ? {connection, candidates, connections} : shown),
      open,
      visit: open && (!shown.open || isAnotherBank) ? shown.visit + 1 : shown.visit,
    });
  if (!shown.connection) return null;
  return (
    <Question
      key={shown.visit}
      open={open}
      connection={shown.connection}
      candidates={shown.candidates}
      connections={shown.connections}
      {...props}
    />
  );
}

function useFreshPairs(asking: {open: boolean; sending: boolean}) {
  const pairs = useFreshAnswer(useQuery({...joinCandidatesQueryOptions, enabled: false}), {
    ...asking,
    queryKey: joinCandidatesQueryOptions.queryKey,
  });
  const {bankConnections, ...read} = useGetAllBankConnections();
  const banks = useFreshAnswer(
    {...read, data: bankConnections},
    {...asking, queryKey: bankConnectionsQueryOptions.queryKey},
  );
  return {
    isRead: pairs.answer !== undefined && banks.answer !== undefined,
    failure: pairs.failure ?? banks.failure,
  };
}

const dayRange = (from: string | null, through: string | null) =>
  from && through ? datedRangeLabel(from, through, localDate()) : null;

function Question({
  open,
  connection,
  candidates,
  connections,
  onClose,
  ...layer
}: Omit<JoinQuestionProps, 'connection'> & {open: boolean; connection: BankConnection}) {
  const [choices, setChoices] = useState<JoinChoices>({});
  const {joinAccounts, isPending} = useJoinAccounts();
  const {isRead, failure: readFailure} = useFreshPairs({open, sending: isPending});
  const failure = useFailureReport(
    [JOIN_FAILED, KEEP_APART_FAILED, SYNC_RUNNING, JOIN_UNAVAILABLE],
    {
      toastId: `join-failed-${connection.id}`,
    },
  );
  const {trackOpen, giveWay} = failure;
  useEffect(() => trackOpen(open), [open, trackOpen]);
  const accountName = useAccountName();
  const artwork = useBankArtwork([connection.aspspName]);
  const accounts = new Map(
    connections.flatMap(({bankAccounts}) => bankAccounts.map((account) => [account.id, account])),
  );
  const entries = joinEntries(candidates);
  const answer = joinAnswer(entries, choices);
  const count = answer.join.length;
  const leavesApart = entries.some((entry) => chosenIn(entry, choices) === null);
  const choose = (importedAccountId: string, syncedAccountId: string | null) => {
    giveWay();
    setChoices((current) => ({...current, [importedAccountId]: syncedAccountId}));
  };

  const send = async () => {
    const report = failure.attempt(count === 0 ? KEEP_APART_FAILED : JOIN_FAILED);
    try {
      await joinAccounts(answer);
      onClose();
    } catch (error) {
      const code = errorCode(error, ['sync_running', 'join_unavailable']);
      if (code) report(error, {said: code === 'sync_running' ? SYNC_RUNNING : JOIN_UNAVAILABLE});
      else report(error);
    }
  };
  const canTryAgain = failure.failed && failure.inPlace.text !== JOIN_UNAVAILABLE;
  const label = count === 0 ? 'Keep all apart' : `Join ${countLabel(count, 'account')}`;

  const nameOf = (account: BankAccount | undefined, otherwise: string) =>
    account ? accountName(account) : otherwise;
  const synced = (syncedAccountId: string) => {
    const account = accounts.get(syncedAccountId);
    const name = nameOf(account, connection.aspspName);
    return {
      mark: (
        <BankMark name={connection.aspspName} artwork={artwork(connection.aspspName, connection)} />
      ),
      title: name,
      detail: dotted(['Synced', account && accountSubline(account, name)]),
    };
  };
  return (
    <Layer
      open={open}
      title={JOIN_QUESTION}
      onClose={onClose}
      footer={
        <div className='flex w-full flex-col gap-2'>
          <FailureAboveButton failure={failure.inPlace}>
            <span role='status' className='block text-detail text-ink-quiet'>
              <HoldRoom as='text' room={[ASKED_ONCE]}>
                {leavesApart && ASKED_ONCE}
              </HoldRoom>
            </span>
          </FailureAboveButton>
          <CommitButton
            busy={isPending}
            busyLabel={count === 0 ? 'Saving…' : 'Joining…'}
            locked={!isRead}
            failure={null}
            other={{label: 'Not now', onSelect: onClose}}
            onClick={() => void send()}
          >
            {canTryAgain ? 'Try again' : label}
          </CommitButton>
        </div>
      }
      {...layer}
    >
      <p className='pb-4 text-copy text-pretty wrap-anywhere text-ink-soft'>
        {`Joining turns the two into one account. Your imported transactions stay, and new ones come from ${connection.aspspName}. For days in both, the bank's transactions are kept, with your categories, notes and tags.`}
      </p>
      {readFailure && (
        <FailedLoad size='line' title="Couldn't load your accounts" failure={readFailure} />
      )}
      <ul className='divide-y divide-rule border-t border-rule'>
        {entries.map((entry) => {
          const {importedAccountId, candidates: offered} = entry;
          const [first] = offered;
          const name = nameOf(accounts.get(importedAccountId), 'Imported account');
          const imported = <Imported name={name} candidate={first} isRead={isRead} />;
          const chosen = chosenIn(entry, choices);
          return (
            <li key={importedAccountId} className='py-2.5'>
              {offered.length === 1 ? (
                <Checkbox
                  checked={chosen !== null}
                  busy={isPending}
                  locked={!isRead}
                  tickBeside='first-line'
                  onCheckedChange={(ticked) =>
                    choose(importedAccountId, ticked ? first.syncedAccountId : null)
                  }
                >
                  {imported}
                  <Into {...synced(first.syncedAccountId)} match={first.match} />
                </Checkbox>
              ) : (
                <SeveralMatches
                  entry={entry}
                  name={name}
                  imported={imported}
                  chosen={chosen}
                  busy={isPending}
                  locked={!isRead}
                  synced={synced}
                  onChoose={choose}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Layer>
  );
}

function Imported({
  name,
  candidate,
  isRead,
}: {
  name: string;
  candidate: BankAccountJoinCandidate;
  isRead: boolean;
}) {
  const range = dayRange(candidate.importedFrom, candidate.importedThrough);
  const count = countLabel(candidate.importedTransactionCount, 'transaction');
  const line = `Imported${DOT}${count}${range ? `, ${range}` : ''}`;
  return (
    <span className='block text-ink'>
      <span className='block text-choice wrap-anywhere'>{name}</span>
      <span className='block text-detail text-pretty text-ink-quiet'>
        <HoldRoom as='text' room={[line]}>
          {isRead ? line : `Imported${DOT}… transactions`}
        </HoldRoom>
      </span>
    </span>
  );
}

type Side = {mark: ReactNode; title: string; detail: string};

function Into({mark, title, detail, match}: Side & Pick<BankAccountJoinCandidate, 'match'>) {
  return (
    <span className='mt-2 flex items-center gap-2.5 text-ink'>
      {mark}
      <span className='min-w-0'>
        <span className='block text-choice wrap-anywhere'>{title}</span>
        <span className='block text-detail text-pretty text-ink-quiet'>{detail}</span>
        <span className='block text-detail text-ink-quiet'>
          {match === 'iban' ? 'Same IBAN' : 'Same bank and currency'}
        </span>
      </span>
    </span>
  );
}

function SeveralMatches({
  entry: {importedAccountId, candidates},
  name,
  imported,
  chosen,
  busy,
  locked,
  synced,
  onChoose,
}: {
  entry: JoinEntry;
  name: string;
  imported: ReactNode;
  chosen: string | null;
  busy: boolean;
  locked: boolean;
  synced: (syncedAccountId: string) => Side;
  onChoose: (importedAccountId: string, syncedAccountId: string | null) => void;
}) {
  return (
    <>
      <div className={cn(busy && 'opacity-50')}>
        {imported}
        <p aria-hidden className='pt-2 text-detail text-ink-quiet'>
          Join into
        </p>
      </div>
      <ChoiceRows
        label={`Join ${name} into`}
        value={chosen ?? APART}
        busy={busy}
        locked={locked}
        rows={[
          ...candidates.map(({syncedAccountId}) => ({
            value: syncedAccountId,
            ...synced(syncedAccountId),
          })),
          {value: APART, title: 'Keep apart'},
        ]}
        onValueChange={(value) => onChoose(importedAccountId, value === APART ? null : value)}
      />
    </>
  );
}
