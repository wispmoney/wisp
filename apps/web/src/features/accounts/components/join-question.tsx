import {useQuery} from '@tanstack/react-query';
import type {BankAccount, BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {ArrowDown, FileUp, Unlink2} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';

import {Checkbox} from '@/components/core/checkbox';
import {ChoiceRows} from '@/components/core/choice-rows';
import {FailedLoad} from '@/components/core/failed-load';
import {FailureAboveButton} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {Layer, type LayerProps} from '@/components/core/layer';
import {Mark} from '@/components/core/mark';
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
import {type JoinChoices, chosenIn, joinAnswer, joinEntries} from '../utils/join-choices';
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
  const isOne = entries.length === 1;
  const label = () => {
    const [pair] = answer.join;
    if (!pair) return isOne ? 'Keep apart' : 'Keep all apart';
    return isOne
      ? `Join into ${synced(pair.syncedAccountId).title}`
      : `Join ${countLabel(count, 'account')}`;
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
            <span className='line-clamp-1'>{canTryAgain ? 'Try again' : label()}</span>
          </CommitButton>
        </div>
      }
      {...layer}
    >
      <p className='pb-4 text-copy text-pretty wrap-anywhere text-ink-soft'>
        Joining turns the two into one account. For days in both, the bank&apos;s transactions are
        kept, with your categories, notes and tags.
      </p>
      {readFailure && (
        <FailedLoad size='line' title="Couldn't load your accounts" failure={readFailure} />
      )}
      <ul className='divide-y divide-rule border-t border-rule'>
        {entries.map((entry) => {
          const {importedAccountId, candidates: offered} = entry;
          const [first] = offered;
          const name = nameOf(accounts.get(importedAccountId), 'Imported account');
          const parts = {
            name,
            imported: <Imported name={name} candidate={first} isRead={isRead} />,
            chosen: chosenIn(entry, choices),
            busy: isPending,
            locked: !isRead,
            synced,
            onChoose: (syncedAccountId: string | null) =>
              choose(importedAccountId, syncedAccountId),
          };
          return (
            <li key={importedAccountId} className='py-3.5'>
              {offered.length === 1 ? (
                <OneMatch candidate={first} {...parts} />
              ) : (
                <SeveralMatches candidates={offered} {...parts} />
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
    <Side
      mark={<Mark size='bank' icon={<FileUp />} />}
      title={name}
      detail={
        <HoldRoom as='text' room={[line]}>
          {isRead ? line : `Imported${DOT}… transactions`}
        </HoldRoom>
      }
    />
  );
}

type SideProps = {mark: ReactNode; title: string; detail: ReactNode};

function Side({mark, title, detail}: SideProps) {
  return (
    <div className='flex items-center gap-3 text-ink'>
      {mark}
      <div className='min-w-0'>
        <p className='text-choice wrap-anywhere'>{title}</p>
        <p className='text-detail text-pretty text-ink-quiet'>{detail}</p>
      </div>
    </div>
  );
}

function Direction({isJoined}: {isJoined: boolean}) {
  return (
    <p
      className={cn(
        'flex items-center gap-3 py-1.5 text-detail [&_svg]:size-4 [&_svg]:icon-stroke',
        isJoined ? 'text-action' : 'text-ink-quiet',
      )}
    >
      <span aria-hidden className='grid w-bank-mark shrink-0 place-items-center'>
        {isJoined ? <ArrowDown /> : <Unlink2 />}
      </span>
      {isJoined ? 'Joins into' : 'Stays apart from'}
    </p>
  );
}

const APART_RESULT = 'Both accounts stay as they are.';
const joinedResult = (name: string) =>
  `${name} keeps its name and balance, and gets the transactions from your files.`;

function Result({into, names}: {into: string | undefined; names: string[]}) {
  return (
    <p role='status' className='pt-1 text-detail text-pretty wrap-anywhere text-ink-soft'>
      <HoldRoom as='text' room={[APART_RESULT, ...names.map(joinedResult)]}>
        {into === undefined ? APART_RESULT : joinedResult(into)}
      </HoldRoom>
    </p>
  );
}

type MatchProps = {
  name: string;
  imported: ReactNode;
  chosen: string | null;
  busy: boolean;
  locked: boolean;
  synced: (syncedAccountId: string) => SideProps & {detail: string};
  onChoose: (syncedAccountId: string | null) => void;
};

function OneMatch({
  candidate: {syncedAccountId, match},
  name,
  imported,
  chosen,
  busy,
  locked,
  synced,
  onChoose,
}: MatchProps & {candidate: BankAccountJoinCandidate}) {
  const {title, detail, mark} = synced(syncedAccountId);
  const isJoined = chosen !== null;
  return (
    <div role='group' aria-label={`${name} and ${title}`}>
      <div className={cn(busy && 'opacity-50')}>
        {imported}
        <Direction isJoined={isJoined} />
        <Side
          mark={mark}
          title={title}
          detail={dotted([detail, match === 'iban' ? 'Same IBAN' : 'Same bank and currency'])}
        />
      </div>
      <div className='pt-2'>
        <Checkbox
          checked={isJoined}
          busy={busy}
          locked={locked}
          onCheckedChange={(ticked) => onChoose(ticked ? syncedAccountId : null)}
        >
          Join these two
        </Checkbox>
      </div>
      <Result into={isJoined ? title : undefined} names={[title]} />
    </div>
  );
}

function SeveralMatches({
  candidates,
  name,
  imported,
  chosen,
  busy,
  locked,
  synced,
  onChoose,
}: MatchProps & {candidates: BankAccountJoinCandidate[]}) {
  return (
    <>
      <div className={cn(busy && 'opacity-50')}>
        {imported}
        <div aria-hidden>
          <Direction isJoined={chosen !== null} />
        </div>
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
          {value: APART, title: 'Keep apart', mark: <Mark size='bank' icon={<Unlink2 />} />},
        ]}
        onValueChange={(value) => onChoose(value === APART ? null : value)}
      />
      <Result
        into={chosen === null ? undefined : synced(chosen).title}
        names={candidates.map(({syncedAccountId}) => synced(syncedAccountId).title)}
      />
    </>
  );
}
