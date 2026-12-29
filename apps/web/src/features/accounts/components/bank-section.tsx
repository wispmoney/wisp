import {type BankAccountJoinCandidate, UNKNOWN_BANK} from '@wisp/contracts';
import {CircleAlert, Clock3, FileUp, RefreshCw} from 'lucide-react';
import {type MouseEvent, type ReactNode, useId} from 'react';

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
import {isSyncBroken} from '@/features/banking/utils/bank-sync-status';
import {formatMoney} from '@/utils/money';

import {AccountRow} from './account-row';
import {BankLine} from './bank-line';
import {JoinReviewLine} from './join-review-line';

export type ListProps = {
  artwork: BankArtworkLookup;
  coveredThrough: (accountId: string) => string | null | undefined;
  bankSync: boolean;
  now: number;
  openId: string | undefined;
  onOpen: (accountId: string) => void;
  onImport?: (event: MouseEvent<HTMLElement>) => void;
  onReview: (connectionId: string) => void;
};

export function BankLabel({
  name,
  nameId,
  total,
}: {
  name: ReactNode;
  nameId?: string;
  total?: ReactNode;
}) {
  return (
    <header className='flex flex-wrap items-baseline gap-x-3 pb-1 font-text'>
      <h2 id={nameId} className='min-w-0 flex-[1_1_60%] text-group wrap-anywhere text-ink-quiet'>
        {name}
      </h2>
      {total && (
        <span className='ml-auto text-group-value whitespace-nowrap text-ink-quiet tabular-nums'>
          {total}
        </span>
      )}
    </header>
  );
}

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
  const problem = connection && connectionProblem(connection, now, bankSync);
  const isBehind = connection && !problem && isSyncBroken(connection, now);
  const old = connection
    ? []
    : accounts.flatMap(({account, connection: files}) => {
        const through = coveredThrough(account.id);
        const {tone} = accountFreshness({
          connection: files,
          coveredThrough: through,
          now,
          bankSync,
        });
        return through && tone === 'warning' ? {account, through} : [];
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
          icon={<CircleAlert className='text-attention' />}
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
        >
          <span className='text-attention'>{problem.label}</span>
          {problem.detail && `\u00a0· ${problem.detail}`}
        </BankLine>
      )}
      {isBehind && (
        <BankLine data-testid='bank-behind' icon={<Clock3 />}>
          {
            accountFreshness({
              connection,
              coveredThrough: coveredThrough(connection.bankAccounts[0]?.id ?? ''),
              now,
              bankSync,
            }).label
          }
        </BankLine>
      )}
      {old.map(({account, through}) => (
        <BankLine
          key={account.id}
          data-testid='old-statement'
          icon={<CircleAlert className='text-attention' />}
          action={
            onImport && (
              <Button variant='text' icon={<FileUp />} onClick={onImport}>
                Add a newer statement
              </Button>
            )
          }
        >
          {hasSeveral && `${nameOf(account)}\u00a0· `}
          <span className='text-attention'>
            {hasSeveral ? 'nothing after' : 'Nothing after'} {shortDate(through, now)}
          </span>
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
            />
          ))}
        </ul>
      )}
    </section>
  );
}
