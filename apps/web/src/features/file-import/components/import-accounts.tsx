import {type BankImportSummary, UNKNOWN_BANK} from '@wisp/contracts';

import {RowLine, RowLink} from '@/components/core/row';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountSubline, besideName} from '@/features/banking/utils/bank-account-name';

import {nameEndsWithCurrency} from '../utils/import-format';
import {type KnownAccount, importAccountName} from './use-known-accounts';

const bankOf = ({synced, connection, account}: KnownAccount) =>
  synced ? connection.aspspName : account.bankName?.trim() || null;

export function ImportAccounts({
  accounts,
  known,
}: {
  accounts: BankImportSummary['accounts'];
  known: Map<string, KnownAccount>;
}) {
  const banks = accounts.map(({id}) => {
    const match = known.get(id);
    return match ? bankOf(match) : null;
  });
  const artwork = useBankArtwork(banks);
  return (
    <ul aria-label='Went to' className='divide-y divide-rule' data-testid='bank-import-accounts'>
      {accounts.map((account, index) => {
        const match = known.get(account.id);
        const bank = banks[index];
        const name = importAccountName(account, known);
        const detail = besideName(name, [
          account.created && 'New account',
          match && accountSubline(match.account, name),
          !nameEndsWithCurrency(name, account.currency) && account.currency,
          match && (bank ?? UNKNOWN_BANK),
        ]);
        const leading = <BankMark round name={bank} artwork={artwork(bank)} />;
        return (
          <li key={account.id}>
            {match ? (
              <RowLink
                look='wrapped'
                leading={leading}
                title={name}
                detail={detail}
                to='/accounts'
                search={{accountId: account.id}}
              />
            ) : (
              <RowLine leading={leading} title={name} detail={detail} value='' />
            )}
          </li>
        );
      })}
    </ul>
  );
}
