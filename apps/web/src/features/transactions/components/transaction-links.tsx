import type {LinkProps} from '@tanstack/react-router';
import type {BankTransaction} from '@wisp/contracts';

import {FigureRoom} from '@/components/core/figure';
import {RowLink} from '@/components/core/row';
import {RowList} from '@/components/core/row-list';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {MerchantMark} from '@/features/banking/components/merchant-mark';
import {
  reportingCurrencyKnown,
  useReportingCurrency,
} from '@/features/reporting-currency/api/use-reporting-currency';
import {longestOf} from '@/utils/figure-text';

import {secondAmount, shortDate, signedAmount} from '../utils/lines';
import {drawTransaction} from './transaction-drawing';

export function TransactionLinks({
  transactions,
  today,
  linkTo,
}: {
  transactions: BankTransaction[];
  today: string;
  linkTo: (id: string) => Pick<LinkProps, 'to' | 'search' | 'state' | 'resetScroll'>;
}) {
  const {rowAccount} = useActiveBankAccounts();
  const settings = useReportingCurrency();
  const main = reportingCurrencyKnown(settings) ? settings.data : 'loading';
  const items = transactions.map((transaction) => ({
    transaction,
    second: secondAmount(transaction, main),
  }));
  const longest = longestOf(
    items.flatMap(({transaction, second}) => [
      {text: signedAmount(Number(transaction.amount), transaction.currency)},
      {text: second?.text ?? ''},
    ]),
  );
  return (
    <FigureRoom as='column' longest={longest}>
      <RowList columns={2}>
        {items.map(({transaction, second}) => (
          <li key={transaction.id} className='@container/rows min-h-row'>
            <RowLink
              look='list'
              leading={<MerchantMark transaction={transaction} />}
              {...drawTransaction({
                transaction,
                account: rowAccount(transaction),
                second,
                dateInDetail: shortDate(
                  transaction.date,
                  transaction.date?.slice(0, 4) !== today.slice(0, 4),
                ),
              })}
              {...linkTo(transaction.id)}
            />
          </li>
        ))}
      </RowList>
    </FigureRoom>
  );
}
