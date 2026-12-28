import type {BankAccount, BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {type ReactNode, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {Checkbox} from '@/components/core/checkbox';
import {ChoiceRows} from '@/components/core/choice-rows';
import {FailingLine} from '@/components/core/gives-way';
import {Layer, type LayerProps} from '@/components/core/layer';
import {CommitButton} from '@/components/shared/commit-button';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {shortDate} from '@/features/banking/utils/account-freshness';
import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {plural} from '@/features/file-import/utils/import-format';
import {useFailureReport} from '@/hooks/use-failure-report';
import {errorCode} from '@/utils/api';

import {useJoinAccounts} from '../api/use-join-accounts';
import {
  type JoinChoices,
  type JoinEntry,
  chosenIn,
  joinAnswer,
  joinEntries,
} from '../utils/join-choices';
import {JOIN_FAILED, JOIN_QUESTION, JOIN_UNAVAILABLE, SYNC_RUNNING} from '../utils/join-copy';

const APART = 'apart';

type JoinQuestionProps = Pick<LayerProps, 'panel' | 'opener' | 'onClose'> & {
  connection: BankConnection | undefined;
  candidates: BankAccountJoinCandidate[];
  connections: BankConnection[];
};

export function JoinQuestion({connection, candidates, connections, ...props}: JoinQuestionProps) {
  const open = connection !== undefined && candidates.length > 0;
  const [shown, setShown] = useState({connection, candidates, connections, open, visit: 0});
  const isStale =
    connection !== shown.connection ||
    connections !== shown.connections ||
    candidates.length !== shown.candidates.length ||
    candidates.some((one, index) => one !== shown.candidates[index]);
  if (open !== shown.open || (open && isStale))
    setShown({
      ...(open ? {connection, candidates, connections} : shown),
      open,
      visit: open && !shown.open ? shown.visit + 1 : shown.visit,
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

function dayRange(from: string | null, through: string | null) {
  if (!from || !through) return null;
  return from === through ? shortDate(through) : `${shortDate(from)} to ${shortDate(through)}`;
}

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
  const failure = useFailureReport([JOIN_FAILED, SYNC_RUNNING, JOIN_UNAVAILABLE], {
    toastId: `join-failed-${connection.id}`,
  });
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
  const choose = (importedAccountId: string, syncedAccountId: string | null) => {
    giveWay();
    setChoices((current) => ({...current, [importedAccountId]: syncedAccountId}));
  };

  const send = async () => {
    const report = failure.attempt();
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
  const label = count === 0 ? 'Keep all apart' : `Join ${plural(count, 'account')}`;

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
      detail: ['Synced', account && accountSubline(account, name)].filter(Boolean).join(' · '),
    };
  };
  return (
    <Layer
      open={open}
      title={JOIN_QUESTION}
      onClose={onClose}
      footer={
        <div className='flex w-full flex-col gap-2'>
          <p className='text-detail text-balance text-ink-quiet'>
            <FailingLine failure={failure.inPlace}>
              You can undo joining for an hour. Accounts you undo or leave unticked stay apart, and
              you won&apos;t be asked about them again.
            </FailingLine>
          </p>
          <CommitButton
            busy={isPending}
            busyLabel={count === 0 ? 'Saving…' : 'Joining…'}
            failure={null}
            onClick={() => void send()}
          >
            {canTryAgain ? 'Try again' : label}
          </CommitButton>
          <Button variant='quiet' onClick={onClose}>
            Not now
          </Button>
        </div>
      }
      {...layer}
    >
      <p className='pb-4 text-copy text-balance wrap-anywhere text-ink-soft'>
        {`Joining turns the two into one account. Your imported transactions stay, and new ones come from ${connection.aspspName}. For days that are in both, the transactions from ${connection.aspspName} are kept, with your categories, notes and tags.`}
      </p>
      <ul className='divide-y divide-rule border-t border-rule'>
        {entries.map((entry) => {
          const {importedAccountId, candidates: offered} = entry;
          const [first] = offered;
          const name = nameOf(accounts.get(importedAccountId), 'Imported account');
          const imported = <Imported name={name} candidate={first} />;
          const chosen = chosenIn(entry, choices);
          return (
            <li key={importedAccountId} className='py-2.5'>
              {offered.length === 1 ? (
                <Checkbox
                  checked={chosen !== null}
                  busy={isPending}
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

function Imported({name, candidate}: {name: string; candidate: BankAccountJoinCandidate}) {
  const range = dayRange(candidate.importedFrom, candidate.importedThrough);
  const count = plural(candidate.importedTransactionCount, 'transaction');
  return (
    <span className='block text-ink'>
      <span className='block text-choice wrap-anywhere'>{name}</span>
      <span className='block text-detail text-balance text-ink-quiet'>
        {`Imported · ${count}${range ? `, ${range}` : ''}`}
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
        <span className='block text-detail text-balance text-ink-quiet'>{detail}</span>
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
  synced,
  onChoose,
}: {
  entry: JoinEntry;
  name: string;
  imported: ReactNode;
  chosen: string | null;
  busy: boolean;
  synced: (syncedAccountId: string) => Side;
  onChoose: (importedAccountId: string, syncedAccountId: string | null) => void;
}) {
  return (
    <>
      {imported}
      <p aria-hidden className='pt-2 text-detail text-ink-quiet'>
        Join into
      </p>
      <ChoiceRows
        label={`Join ${name} into`}
        value={chosen ?? APART}
        busy={busy}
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
