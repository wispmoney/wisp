import {createFileRoute} from '@tanstack/react-router';
import {z} from 'zod';

import {loadDetailsCode} from '@/components/shell/details/details-code';
import {AccountsPage} from '@/features/accounts/components/accounts-page';
import {dayParam} from '@/features/banking/types/report-search';
import {handleAuthenticatedRedirect} from '@/utils/handle-redirect';
import {pageHead} from '@/utils/page-title';

const bankConnectionResultSchema = z.enum(['connected', 'no_accounts', 'cancelled', 'error']);

const searchSchema = z.object({
  result: bankConnectionResultSchema.optional(),
  accountId: z.string().optional().catch(undefined),
  join: z.string().optional().catch(undefined),
  day: dayParam,
  range: z.enum(['3m', 'all']).optional().catch(undefined),
});

export const Route = createFileRoute('/accounts/')({
  head: pageHead('Accounts'),
  component: AccountsIndex,
  validateSearch: searchSchema,
  beforeLoad: ({context, location}) => {
    handleAuthenticatedRedirect(context, location);
  },
  loader: () => {
    void loadDetailsCode('account');
  },
});

function AccountsIndex() {
  return <AccountsPage search={Route.useSearch()} />;
}
