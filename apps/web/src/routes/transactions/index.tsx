import {createFileRoute, stripSearchParams} from '@tanstack/react-router';

import {readBankTransactionSearch} from '@/features/banking/utils/transaction-address';
import {TransactionsPage} from '@/features/transactions/components/transactions-page';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

export const Route = createFileRoute('/transactions/')({
  head: pageHead('Transactions'),
  component: TransactionsRoute,
  validateSearch: readBankTransactionSearch,
  search: {
    middlewares: [stripSearchParams(['pageIndex', 'pageSize', 'needsAttention'] as never)],
  },
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
});

function TransactionsRoute() {
  return <TransactionsPage searchParams={Route.useSearch()} />;
}
