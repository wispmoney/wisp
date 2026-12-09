import {Link} from '@tanstack/react-router';
import type {BankImportSummary} from '@wisp/contracts';
import {ChevronRight, FileWarning} from 'lucide-react';
import {useState} from 'react';

import {Alert, AlertAction, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {UNKNOWN_BANK} from '@/features/accounts/utils/account-labels';
import {type BankLogos, bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {
  ACCOUNT_TILE,
  AccountTypeIcon,
  ImportedFilesTile,
} from '@/features/banking/components/account-tiles';
import {BankLogo} from '@/features/banking/components/bank-logo';
import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {cn} from '@/utils/cn';

import {
  STATEMENT_GAPS_COPY,
  formatCount,
  formatDateRange,
  missingAmount,
  nameEndsWithCurrency,
} from '../utils/import-format';
import {ImportBalancePrompts} from './account-balance';
import {NeverSentRows} from './never-sent-rows';
import {type KnownAccount, importAccountName, useKnownAccounts} from './use-known-accounts';

type Fact = {label: string; value: string; attention?: boolean};

/** The import's new transactions, its other counts above zero, then the dates its statements cover. */
function summaryFacts(summary: BankImportSummary): Fact[] {
  const range = formatDateRange(summary.dateFrom, summary.dateTo);
  const facts: Fact[] = [
    {
      label: 'New transactions',
      value: summary.rowsAdded === 0 ? 'None' : formatCount(summary.rowsAdded),
    },
    ...(summary.rowsAlreadyPresent > 0
      ? [{label: 'Already in Wisp', value: formatCount(summary.rowsAlreadyPresent)}]
      : []),
    ...(summary.rowsDoubtful > 0
      ? [{label: 'Possible duplicates', value: formatCount(summary.rowsDoubtful), attention: true}]
      : []),
  ];
  return range ? [...facts, {label: 'Period', value: range}] : facts;
}

/**
 * What one import did: a statement gap first, then one card of its counts, the dates it covered and the accounts it
 * went to, which open their account page. `onImport` starts another import, offered where the statements skip days;
 * `onClose` closes the import as an account opens.
 */
export function ImportSummaryBody({
  summary,
  onImport,
  onClose,
}: {
  summary: BankImportSummary;
  onImport?: () => void;
  onClose?: () => void;
}) {
  const known = useKnownAccounts();
  const facts = summaryFacts(summary);
  // The never-sent rows added, in either list: both read one list of rows, and an added row stays shown as added
  // when a list folds or the list is read again.
  const [neverSentAdded, setNeverSentAdded] = useState<ReadonlySet<string>>(new Set());
  const neverSent = {
    added: neverSentAdded,
    onAdded: (ids: readonly string[]) =>
      setNeverSentAdded((current) => new Set([...current, ...ids])),
  };

  return (
    <div className='grid grid-cols-1 gap-5' data-testid='bank-import-summary'>
      <StatementGaps summary={summary} known={known} onImport={onImport} />
      <div className='divide-y overflow-hidden rounded-lg border bg-card'>
        <dl className='divide-y'>
          {facts.map(({label, value, attention}) => (
            <div
              key={label}
              className='flex min-h-11 items-center justify-between gap-4 px-4 py-2.5'
            >
              <dt className='text-body'>{label}</dt>
              <dd className={cn('text-right numeric text-body', attention && 'text-warning')}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {summary.accounts.length > 0 && (
          <ImportAccounts summary={summary} known={known} onOpen={onClose} />
        )}
      </div>
      <NeverSentRows summary={summary} kind='not_in_bank' {...neverSent} />
      <NeverSentRows summary={summary} kind='removed_by_sync' {...neverSent} />
      <ImportBalancePrompts summary={summary} />
    </div>
  );
}

/**
 * Where a statement of the drop does not open at the balance the one before it closed at: the days between them and
 * what the missing transactions add up to, with the account's name when the drop went to several accounts.
 */
function StatementGaps({
  summary,
  known,
  onImport,
}: {
  summary: BankImportSummary;
  known: Map<string, KnownAccount>;
  onImport?: () => void;
}) {
  const gaps = summary.statementGaps;
  if (gaps.length === 0) return null;
  const named = summary.accounts.length > 1;
  return (
    <Alert variant='warning' data-testid='bank-import-statement-gaps'>
      <FileWarning aria-hidden='true' />
      <AlertTitle>{STATEMENT_GAPS_COPY.title}</AlertTitle>
      <AlertDescription>
        <p>{STATEMENT_GAPS_COPY.description}</p>
        <ul className='mt-3 grid w-full grid-cols-1 gap-2'>
          {gaps.map((gap, index) => {
            const account = summary.accounts.find(({id}) => id === gap.bankAccountId);
            return (
              <li
                // One account can have a gap on the same days in two formats of one drop.
                key={`${gap.bankAccountId}:${gap.from}:${gap.to}:${index}`}
                className='flex items-baseline justify-between gap-4 text-foreground'
              >
                <span className='min-w-0'>
                  <span className='block'>{formatDateRange(gap.from, gap.to)}</span>
                  {named && account && (
                    <span className='block text-body-small wrap-anywhere text-muted-foreground'>
                      {importAccountName(account, known)}
                    </span>
                  )}
                </span>
                <span className='numeric whitespace-nowrap'>
                  {missingAmount(gap.amount, gap.currency)}
                </span>
              </li>
            );
          })}
        </ul>
      </AlertDescription>
      {onImport && (
        <AlertAction>
          <Button
            variant='outline'
            size='sm'
            onClick={onImport}
            className='max-sm:h-11 max-sm:w-full'
          >
            {STATEMENT_GAPS_COPY.action}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

function ImportAccounts({
  summary,
  known,
  onOpen,
}: {
  summary: BankImportSummary;
  known: Map<string, KnownAccount>;
  onOpen?: () => void;
}) {
  const logos = useBankLogos(true);
  return (
    <ul aria-label='Went to' className='divide-y' data-testid='bank-import-accounts'>
      {summary.accounts.map((account) => {
        const match = known.get(account.id);
        const name = importAccountName(account, known);
        const subline = match ? accountSubline(match.account) : '';
        const detail = [
          account.created && 'New account',
          subline,
          !nameEndsWithCurrency(name, account.currency) && account.currency,
          match &&
            (match.synced
              ? match.connection.aspspName
              : match.account.bankName?.trim() || UNKNOWN_BANK),
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <li
            key={account.id}
            className='relative grid min-h-15 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 has-[a]:hover:wash-hover has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ring'
          >
            <AccountTile match={match} logos={logos} />
            <span className='min-w-0'>
              {/* An account removed since the import has no page to open. */}
              {match ? (
                <Link
                  to='/accounts'
                  search={{accountId: account.id}}
                  onClick={onOpen}
                  className='block text-body wrap-anywhere outline-none after:absolute after:inset-0'
                >
                  {name}
                </Link>
              ) : (
                <span className='block text-body wrap-anywhere'>{name}</span>
              )}
              <span className='block text-body-small wrap-anywhere text-muted-foreground'>
                {detail}
              </span>
            </span>
            {match && <ChevronRight aria-hidden='true' className='size-4 text-faint' />}
          </li>
        );
      })}
    </ul>
  );
}

function AccountTile({match, logos}: {match?: KnownAccount; logos: BankLogos}) {
  if (!match)
    return (
      <span aria-hidden='true' className={cn(ACCOUNT_TILE, 'rounded-md')}>
        <AccountTypeIcon type={null} />
      </span>
    );
  const {connection, account, synced} = match;
  return (
    <span className='relative size-9' data-testid='bank-import-account-tile'>
      {synced ? (
        <BankLogo
          bank={{
            name: connection.aspspName,
            ...logos[bankLogoKey(connection.aspspName, connection.aspspCountry)],
          }}
          className='size-9 rounded-md text-body-small shadow-none'
          imageClassName='p-1'
        />
      ) : (
        <ImportedFilesTile />
      )}
      <span
        aria-hidden='true'
        className={cn(ACCOUNT_TILE, 'absolute -right-1.5 -bottom-1.5 size-5')}
      >
        <AccountTypeIcon type={account.cashAccountType} className='size-3' />
      </span>
    </span>
  );
}
