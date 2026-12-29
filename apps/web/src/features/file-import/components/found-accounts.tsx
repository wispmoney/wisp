import {BANK_ACCOUNT_ALIAS_MAX_LENGTH, type BankImportPreview} from '@wisp/contracts';
import type {ComponentProps} from 'react';

import {Badge} from '@/components/core/badge';
import {TextField} from '@/components/core/field';
import {useNameField} from '@/features/banking/hooks/use-name-field';
import {accountSubline} from '@/features/banking/utils/bank-account-name';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import {formatDateRange} from '../utils/import-format';
import {countWords, totalIn} from '../utils/preview-counts';

const NAME = 'Account name';

function NameField({
  name,
  ...props
}: {name: string} & Pick<ComponentProps<typeof TextField>, 'aria-label' | 'busy' | 'onChange'>) {
  const field = useNameField(name);
  return (
    <TextField
      label={NAME}
      autoComplete='off'
      maxLength={BANK_ACCOUNT_ALIAS_MAX_LENGTH}
      {...props}
      {...field}
    />
  );
}

export function FoundAccounts({
  accounts,
  names,
  busy,
  onName,
}: {
  accounts: BankImportPreview['accounts'];
  names: readonly string[];
  busy: boolean;
  onName: (index: number, name: string) => void;
}) {
  const areSeveral = accounts.length > 1;
  return (
    <ul className='divide-y divide-rule font-text'>
      {accounts.map((account, index) => (
        <li key={account.id ?? `new-${index}`} className='py-4.5 first:pt-0'>
          <NameField
            aria-label={
              areSeveral
                ? `${NAME}, ${formatCount(index + 1)} of ${formatCount(accounts.length)}`
                : undefined
            }
            name={names[index] ?? ''}
            busy={busy}
            onChange={(event) => onName(index, event.target.value)}
          />
          <p className='flex items-start gap-2.25 pt-2.25 text-detail text-ink-quiet'>
            <Badge tone='neutral'>{account.id === null ? 'New' : 'Matched'}</Badge>
            <span className='min-w-0 flex-1 pt-0.75 wrap-anywhere tabular-nums'>
              {[
                account.bankName,
                accountSubline(account),
                account.currency,
                areSeveral ? countWords(account) : countLabel(totalIn(account), 'transaction'),
                areSeveral && formatDateRange(account.dateFrom, account.dateTo),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}
