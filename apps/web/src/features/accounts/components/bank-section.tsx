import {type BankAccount, type BankAccountJoinCandidate, UNKNOWN_BANK} from '@wisp/contracts';
import {CircleAlert, Clock3, FileUp, RefreshCw} from 'lucide-react';
import {type MouseEvent, useId} from 'react';

import {Button} from '@/components/core/button';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {useAccountName} from '@/features/banking/api/use-account-names';
import type {BankArtworkLookup} from '@/features/banking/api/use-bank-artwork';
import {
  accountFreshness,
  connectionProblems,
  shortDate,
} from '@/features/banking/utils/account-freshness';
import type {BankGroup} from '@/features/banking/utils/account-groups';
import {isFileConnection, isSyncBroken} from '@/features/banking/utils/bank-sync-status';
import {formatMoney} from '@/utils/money';

import {AccountRow} from './account-row';
import {BankLabel} from './bank-label';
import {BankLine} from './bank-line';
import {JoinReviewLine} from './join-review-line';
import {LineWords} from './line-words';
import {problemLine} from './problem-line';

export type ListProps = {
  artwork: BankArtworkLookup;
  coveredThrough: (account: BankAccount) => string | null | undefined;
  bankSync: boolean;
  now: number;
  openId: string | undefined;
  onOpen: (accountId: string) => void;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  holdsImportRoom: boolean;
  onReview: (connectionId: string) => void;
};

export function BankSection({
  group,
  id,
  candidates,
  artwork,
  coveredThrough,
  bankSync,
  now,
  openId,
  onOpen,
  onImport,
  holdsImportRoom,
  onReview,
}: ListProps & {
  group: BankGroup;
  id?: string;
  candidates: BankAccountJoinCandidate[];
}) {
  const {reconnect, isStarting} = useConnectBank();
  const nameOf = useAccountName();
  const {connection, accounts} = group;
  const nameId = useId();
  const hasSeveral = accounts.length > 1;
  const problems = connection ? connectionProblems(connection, now, bankSync) : [];
  const isBehind = connection && problems.length === 0 && isSyncBroken(connection, now);
  const first = connection?.bankAccounts.find(({isHidden}) => !isHidden);
  const behind =
    isBehind &&
    accountFreshness({
      connection,
      coveredThrough: first && coveredThrough(first),
      now,
      bankSync,
    });
  const old = accounts.flatMap(({account, connection: files}) => {
    if (!isFileConnection(files)) return [];
    const through = coveredThrough(account);
    const freshness = accountFreshness({
      connection: files,
      coveredThrough: through,
      now,
      bankSync,
    });
    return through && freshness?.tone === 'warning'
      ? {account, through, label: freshness.label}
      : [];
  });

  return (
    <section
      aria-labelledby={nameId}
      id={id}
      data-testid={`bank-group-${group.key}`}
      className='scroll-mt-(--group-top)'
    >
      <BankLabel
        name={group.name ?? UNKNOWN_BANK}
        nameId={nameId}
        total={hasSeveral && group.total && formatMoney(group.total.amount, group.total.currency)}
      />
      {connection && problems.length > 0 && (
        <BankLine
          data-testid='bank-problem'
          action={
            problems.some(({action}) => action === 'reconnect') && (
              <Button
                variant='text'
                icon={<RefreshCw />}
                busy={isStarting}
                busyLabel='Starting…'
                onClick={() => void reconnect(connection)}
              >
                Reconnect
              </Button>
            )
          }
        >
          {problems.map(({label, tone, inList}) => (
            <LineWords key={label} {...problemLine({tone, ...inList})} underMarks />
          ))}
        </BankLine>
      )}
      {behind && (
        <BankLine data-testid='bank-behind'>
          <LineWords icon={<Clock3 />} underMarks>
            {behind.label}
          </LineWords>
        </BankLine>
      )}
      {!connection &&
        old.map(({account, through}) => (
          <BankLine
            key={account.id}
            data-testid='old-statement'
            action={
              (onImport || holdsImportRoom) && (
                <Button
                  variant='text'
                  icon={<FileUp />}
                  aria-describedby={`${nameId}-${account.id}`}
                  onClick={onImport}
                  className={onImport ? undefined : 'invisible'}
                >
                  Add statement
                </Button>
              )
            }
          >
            <LineWords icon={<CircleAlert className='text-attention' />} underMarks>
              <span id={`${nameId}-${account.id}`}>
                {hasSeveral && `${nameOf(account)}\u00a0· `}
                <span className='text-attention'>
                  {hasSeveral ? 'up to' : 'Up to'} {shortDate(through, now)}
                </span>
              </span>
            </LineWords>
          </BankLine>
        ))}
      {connection && candidates.length > 0 && (
        <JoinReviewLine
          connectionId={connection.id}
          count={new Set(candidates.map(({importedAccountId}) => importedAccountId)).size}
          onReview={onReview}
        />
      )}
      {accounts.length > 0 && (
        <ul className='[&_button]:scroll-mt-(--group-top)'>
          {accounts.map((entry) => (
            <AccountRow
              key={entry.account.id}
              entry={entry}
              artwork={artwork(group.name, group.connection)}
              isOpen={openId === entry.account.id}
              onOpen={onOpen}
              oldImport={
                connection
                  ? old.find(({account}) => account.id === entry.account.id)?.label
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
