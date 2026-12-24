import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';

import {TextLink} from '@/components/core/button';
import {TransactionLinks} from '@/features/transactions/components/transaction-links';

import {useHomeLinks} from '../use-home-opener';
import {HomeSection} from './home-section';

export function LatestTransactions({
  transactions,
  today,
}: {
  transactions: BankTransaction[];
  today: string;
}) {
  const linkFrom = useHomeLinks('latest');
  if (transactions.length === 0) return null;
  return (
    <HomeSection part='latest' action={<AllTransactionsLink />}>
      <TransactionLinks
        transactions={transactions}
        today={today}
        linkTo={(id) => linkFrom(id, {to: '/transactions', search: {transactionId: id}})}
      />
    </HomeSection>
  );
}

export function AllTransactionsLink() {
  const linkFrom = useHomeLinks('latest');
  return (
    <TextLink {...linkFrom('all', {to: '/transactions'})}>
      All
      <ChevronRight aria-hidden />
    </TextLink>
  );
}
