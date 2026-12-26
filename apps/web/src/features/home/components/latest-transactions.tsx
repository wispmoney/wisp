import type {BankTransaction} from '@wisp/contracts';
import {ChevronRight} from 'lucide-react';
import {useLayoutEffect, useRef} from 'react';

import {TextLink} from '@/components/core/button';
import {TransactionLinks} from '@/features/transactions/components/transaction-links';
import {useOpenerLinks} from '@/hooks/use-opener';

import {rememberSectionCounts, roomOf} from '../utils/section-counts';
import {HomeSection} from './home-section';

export function LatestTransactions({
  transactions,
  today,
}: {
  transactions: BankTransaction[];
  today: string;
}) {
  const linkFrom = useOpenerLinks('latest');
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    rememberSectionCounts({latestRoom: roomOf(list.current)});
  });
  if (transactions.length === 0) return null;
  return (
    <HomeSection part='latest' action={<AllTransactionsLink />}>
      <TransactionLinks
        ref={list}
        transactions={transactions}
        today={today}
        linkTo={(id) => linkFrom(id, {to: '/transactions', search: {transactionId: id}})}
      />
    </HomeSection>
  );
}

export function AllTransactionsLink() {
  const linkFrom = useOpenerLinks('latest');
  return (
    <TextLink {...linkFrom('all', {to: '/transactions'})}>
      All
      <ChevronRight aria-hidden />
    </TextLink>
  );
}
