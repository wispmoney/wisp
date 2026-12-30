import {type BankAccount, type BankAccountJoinCandidate, UNKNOWN_BANK} from '@wisp/contracts';
import {CircleAlert, Clock3, FileUp, RefreshCw} from 'lucide-react';
import {type MouseEvent, useId} from 'react';

import {Button} from '@/components/core/button';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import {useAccountName} from '@/features/banking/api/use-account-names';
import type {BankArtworkLookup} from '@/features/banking/api/use-bank-artwork';
import {
  accountFreshness,
  connectionProblem,
  shortDate,
} from '@/features/banking/utils/account-freshness';
import type {BankGroup} from '@/features/banking/utils/account-groups';
import {isFileConnection, isSyncBroken} from '@/features/banking/utils/bank-sync-status';
import {formatMoney} from '@/utils/money';

import {AccountRow} from './account-row';
import {BankLabel} from './bank-label';
import {BankLine} from './bank-line';
import {JoinReviewLine} from './join-review-line';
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
  const twice = connection?.bankAccounts.find(({id}) => id === candidates[0]?.syncedAccountId);
  const hasSeveral = accounts.length > 1;
  const problem = connection && connectionProblem(connection, now, bankSync);
  const isBehind = connection && !problem && isSyncBroken(connection, now);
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
      {problem && (
        <BankLine
          data-testid='bank-problem'
          {...problemLine(problem)}
          action={
            problem.action === 'reconnect' && (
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
        />
      )}
      {behind && (
        <BankLine data-testid='bank-behind' icon={<Clock3 />}>
          {behind.label}
        </BankLine>
      )}
      {!connection &&
        old.map(({account, through}) => (
          <BankLine
            key={account.id}
            data-testid='old-statement'
            icon={<CircleAlert className='text-attention' />}
            action={
              (onImport || holdsImportRoom) && (
                <Button
                  variant='text'
                  icon={<FileUp />}
                  aria-describedby={`${nameId}-${account.id}`}
                  onClick={onImport}
                  className={onImport ? undefined : 'invisible'}
                >
                  Add a newer statement
                </Button>
              )
            }
          >
            <span id={`${nameId}-${account.id}`}>
              {hasSeveral && `${nameOf(account)}\u00a0· `}
              <span className='text-attention'>
                {hasSeveral ? 'nothing after' : 'Nothing after'} {shortDate(through, now)}
              </span>
            </span>
          </BankLine>
        ))}
      {connection && candidates.length > 0 && (
        <JoinReviewLine
          connectionId={connection.id}
          count={new Set(candidates.map(({importedAccountId}) => importedAccountId)).size}
          name={candidates.length === 1 && twice ? nameOf(twice) : undefined}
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
