import {Figure} from '@/components/core/figure';
import {Row} from '@/components/core/row';
import {useAccountName} from '@/features/banking/api/use-account-names';
import {type BankArtwork, BankMark} from '@/features/banking/components/bank-mark';
import {accountBankName} from '@/features/banking/utils/account-bank-name';
import type {AccountEntry} from '@/features/banking/utils/account-groups';
import {isFileConnection} from '@/features/banking/utils/bank-sync-status';
import {dotted} from '@/utils/dotted';

import {accountRow} from '../hooks/use-opened-account';
import {accountDetail} from '../utils/account-labels';
import {balanceText, convertedText} from '../utils/row-balance';

export function AccountRow({
  entry,
  isOpen,
  onOpen,
  artwork,
  namesBank = false,
  oldImport,
}: {
  entry: AccountEntry;
  isOpen: boolean;
  onOpen: (accountId: string) => void;
  artwork?: BankArtwork;
  namesBank?: boolean;
  oldImport?: string;
}) {
  const {account, connection} = entry;
  const name = useAccountName()(account);
  const balance = balanceText(entry);
  const converted = convertedText(entry);
  const facts = dotted([
    namesBank && accountBankName(account),
    accountDetail(account, name),
    isFileConnection(connection) && (oldImport ?? 'Imported'),
  ]);
  return (
    <li data-testid={accountRow(account.id)} className='@container/rows min-h-row'>
      <Row
        selected={isOpen}
        onClick={() => onOpen(account.id)}
        leading={<BankMark size='row' name={account.bankName} artwork={artwork} />}
        title={name}
        {...(oldImport ? {wrappingDetail: [{text: facts}]} : {detail: facts})}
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
