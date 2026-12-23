import type {BankTransaction} from '@wisp/contracts';

import {PageSection, SectionLink, SectionRows} from '@/components/shared/page-section';
import {TransactionListRow} from '@/features/banking/components/transaction-list-row';

export function LatestTransactions({transactions}: {transactions: BankTransaction[]}) {
  if (transactions.length === 0) return null;
  return (
    <PageSection title='Latest transactions' aside={<AllTransactionsLink />}>
      <SectionRows>
        {transactions.map((transaction) => (
          <li key={transaction.id} className='-mx-bleed *:px-bleed'>
            <TransactionListRow
              transaction={transaction}
              link={{to: '/transactions', search: {transactionId: transaction.id}}}
            />
          </li>
        ))}
      </SectionRows>
    </PageSection>
  );
}

export const AllTransactionsLink = () => <SectionLink to='/transactions'>All</SectionLink>;
