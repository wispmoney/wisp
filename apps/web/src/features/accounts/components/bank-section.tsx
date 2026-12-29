import {type BankAccountJoinCandidate, UNKNOWN_BANK} from '@wisp/contracts';
import {CircleAlert, FileUp, RefreshCw} from 'lucide-react';
import {type MouseEvent, type ReactNode, useId} from 'react';

import {Button} from '@/components/core/button';
import {GroupHeading} from '@/components/core/group-heading';
import {useConnectBank} from '@/features/add-data/api/use-connect-bank';
import type {BankArtworkLookup} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {
  type AccountFreshness,
  accountFreshness,
  connectionProblem,
} from '@/features/banking/utils/account-freshness';
import type {AccountEntry, BankGroup} from '@/features/banking/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';
import {formatMoney} from '@/utils/money';

import {AccountRow} from './account-row';
import {BankLine} from './bank-line';
import {JoinReviewLine} from './join-review-line';
import {MarkColumn} from './mark-column';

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

export function BankHeading({
  mark,
  name,
  nameId,
  detail,
  value,
}: {
  mark: ReactNode;
  name: ReactNode;
  nameId?: string;
  detail?: ReactNode;
  value?: ReactNode;
}) {
  return (
    <GroupHeading
      title={
        <span className='flex items-center gap-row-gap py-1.5'>
          <MarkColumn className='-mt-display-top'>{mark}</MarkColumn>
          <span className='min-w-0'>
            <span id={nameId} className='block'>
              {name}
            </span>
            {detail && <span className='block font-text text-detail text-ink-quiet'>{detail}</span>}
          </span>
        </span>
      }
      value={value}
    />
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
  const {connection} = group;
  const nameId = useId();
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
  const line = problem ?? (stalest && freshness(stalest));
  const rowFreshness = (entry: AccountEntry) => {
    if (!isFileConnection(entry.connection) || (!connection && headingFreshness)) return null;
    return freshness(entry);
  };
  const action = () => {
    if (problem?.action === 'reconnect' && connection)
      return (
        <Button
          variant='text'
          icon={<RefreshCw />}
          busy={isStarting}
          busyLabel='Starting…'
          onClick={() => void reconnect(connection)}
        >
          Reconnect
        </Button>
      );
    if (problem || !onImport) return undefined;
    return (
      <Button variant='text' icon={<FileUp />} onClick={onImport}>
        Add a newer statement
      </Button>
    );
  };

  return (
    <section
      aria-labelledby={nameId}
      id={id}
      data-testid={`bank-group-${group.key}`}
      className='scroll-mt-(--group-top)'
    >
      <BankHeading
        mark={<BankMark name={group.name} artwork={artwork(group.name, group.connection)} />}
        name={group.name ?? UNKNOWN_BANK}
        nameId={nameId}
        detail={
          headingFreshness &&
          !line && (
            <span
              data-tone={headingFreshness.tone}
              className={cn(headingFreshness.tone === 'warning' && 'text-attention')}
            >
              {headingFreshness.label}
            </span>
          )
        }
        value={
          group.total &&
          group.accounts.length > 1 &&
          formatMoney(group.total.amount, group.total.currency)
        }
      />
      {line && (
        <BankLine
          data-testid='bank-problem'
          icon={<CircleAlert className='text-attention' />}
          action={action()}
        >
          <span className='text-attention'>{line.label}</span>
          {line.detail && <span className='max-wide:hidden'> · {line.detail}</span>}
        </BankLine>
      )}
      {connection && candidates.length > 0 && (
        <JoinReviewLine
          connectionId={connection.id}
          count={new Set(candidates.map(({importedAccountId}) => importedAccountId)).size}
          onReview={onReview}
        />
      )}
      {group.accounts.length > 0 && (
        <ul className='[&_button]:scroll-below-group'>
          {group.accounts.map((entry) => (
            <AccountRow
              key={entry.account.id}
              entry={entry}
              freshness={rowFreshness(entry)}
              isOpen={openId === entry.account.id}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
