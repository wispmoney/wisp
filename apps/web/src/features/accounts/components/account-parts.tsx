import type {BankAccount, BankConnection} from '@wisp/contracts';

import {ImportedFilesTile} from '@/features/banking/components/account-tiles';
import {type BankArtwork, BankLogo} from '@/features/banking/components/bank-logo';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {cn} from '@/utils/cn';

import type {AccountFreshness} from '../utils/account-freshness';
import {accountSource} from '../utils/account-labels';

export function AccountTile({
  connection,
  artwork,
  className,
}: {
  connection: BankConnection;
  artwork?: BankArtwork;
  className?: string;
}) {
  if (isFileConnection(connection))
    return <ImportedFilesTile testId='account-bank-logo' className={className} />;
  return (
    <BankLogo
      bank={{name: connection.aspspName, ...artwork}}
      className={cn('size-9 rounded-md text-body-small shadow-none', className)}
      imageClassName='p-1'
      testId='account-bank-logo'
    />
  );
}

/** Bank, then type and number. In a `compact` list row phones show only the bank, so the sync status keeps its room. */
export function AccountSource({
  account,
  connection,
  compact,
}: {
  account: BankAccount;
  connection: BankConnection;
  compact?: boolean;
}) {
  const {bank, detail} = accountSource(account, connection);
  return (
    <>
      {bank}
      <span className={cn(compact && bank && 'max-sm:hidden')}>
        {bank && ' · '}
        {detail}
      </span>
    </>
  );
}

const DOT = {ok: 'bg-success', warning: 'bg-warning', quiet: 'bg-faint'} as const;

/** The dot repeats the tone; the words carry it. Its actions (import, reconnect) are on the account's About card. */
export function FreshnessLine({
  freshness,
  compact,
  className,
}: {
  freshness: AccountFreshness;
  /** Where room is short: the status stays on one line and phones leave out its detail. */
  compact?: boolean;
  className?: string;
}) {
  const {tone, label, detail} = freshness;
  return (
    <span
      data-testid='account-freshness'
      data-tone={tone}
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-1.5 text-body-small text-muted-foreground',
        className,
      )}
    >
      <span className={cn('min-w-0', compact && 'truncate', tone === 'warning' && 'text-warning')}>
        {/* Inline, so a wrapped line keeps its dot beside the first word. */}
        <span
          aria-hidden='true'
          className={cn('mr-1.5 inline-block size-1.5 rounded-full align-middle', DOT[tone])}
        />
        {label}
        {detail && (
          <span className={cn('text-muted-foreground', compact && 'max-sm:hidden')}>
            {' '}
            · {detail}
          </span>
        )}
      </span>
    </span>
  );
}
