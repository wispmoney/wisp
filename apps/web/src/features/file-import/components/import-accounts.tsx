import {useRouter} from '@tanstack/react-router';
import {type BankImportSummary, UNKNOWN_BANK} from '@wisp/contracts';

import {RowLine, RowLink} from '@/components/core/row';
import {useBankArtwork} from '@/features/banking/api/use-bank-artwork';
import {BankMark} from '@/features/banking/components/bank-mark';
import {accountSubline, besideName} from '@/features/banking/utils/bank-account-name';
import {openingDetails} from '@/hooks/use-details';
import {opensNewTab} from '@/utils/opens-new-tab';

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
  const rows = accounts.map((account) => {
    const match = known.get(account.id);
    return {account, match, bank: match ? bankOf(match) : null};
  });
  const router = useRouter();
  const artwork = useBankArtwork(rows.map(({bank}) => bank));
  return (
    <ul aria-label='Went to' className='divide-y divide-rule' data-testid='bank-import-accounts'>
      {rows.map(({account, match, bank}) => {
        const name = importAccountName(account, known);
        const detail = besideName(name, [
          account.created && 'New account',
          match && accountSubline(match.account, name),
          !nameEndsWithCurrency(name, account.currency) && account.currency,
          match && (bank ?? UNKNOWN_BANK),
        ]);
        const leading = <BankMark name={bank} artwork={artwork(bank)} />;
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
                onClick={(event) => {
                  if (opensNewTab(event)) return;
                  event.preventDefault();
                  void router.navigate(
                    openingDetails(router, {to: '/accounts', search: {accountId: account.id}}),
                  );
                }}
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
