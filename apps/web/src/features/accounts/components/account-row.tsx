import {Figure} from '@/components/core/figure';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {AccountTypeIcon} from '@/features/banking/components/account-tiles';
import type {BankArtwork} from '@/features/banking/components/bank-logo';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountBankName} from '@/features/banking/utils/account-bank-name';
import type {AccountFreshness} from '@/features/banking/utils/account-freshness';
import type {AccountEntry} from '@/features/banking/utils/account-groups';

import {accountRow} from '../hooks/use-opened-account';
import {accountDetail} from '../utils/account-labels';
import {balanceText, convertedText} from '../utils/row-balance';

export function AccountRow({
  entry,
  freshness = null,
  isOpen,
  onOpen,
  bank,
}: {
  entry: AccountEntry;
  freshness?: AccountFreshness | null;
  isOpen: boolean;
  onOpen: (accountId: string) => void;
  bank?: {artwork?: BankArtwork};
}) {
  const {account} = entry;
  const name = useAccountName()(account);
  const balance = balanceText(entry);
  const converted = convertedText(entry);
  const facts = [bank && accountBankName(account), accountDetail(account, name)].filter(Boolean);
  return (
    <li data-testid={accountRow(account.id)} className='@container/rows min-h-row'>
      <Row
        selected={isOpen}
        onClick={() => onOpen(account.id)}
        leading={
          bank ? (
            <span className='grid w-mark shrink-0 place-items-center'>
              <BankMark name={account.bankName} artwork={bank.artwork} />
            </span>
          ) : (
            <Mark icon={<AccountTypeIcon type={account.cashAccountType} />} />
          )
        }
        title={name}
        detail={
          <>
            {facts.join(' · ')}
            {freshness && (
              <>
                {facts.length > 0 && ' · '}
                <span
                  data-tone={freshness.tone}
                  className={freshness.tone === 'warning' ? 'text-attention' : undefined}
                >
                  {freshness.label}
                </span>
              </>
            )}
          </>
        }
        value={
          <Figure size='amount' longest={{text: balance}}>
            {balance}
          </Figure>
        }
        secondValue={
          converted && (
            <Figure size='detail' longest={{text: converted}}>
              {converted}
            </Figure>
          )
        }
      />
    </li>
  );
}
