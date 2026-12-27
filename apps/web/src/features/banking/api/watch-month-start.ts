import type {QueryClient} from '@tanstack/react-query';
import type {Account} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {merchantQueryKeys} from './merchant-query-keys';

// apps/web/docs/frontend-conventions.md, "Query caches": a changed month start drops every figure counted by month.
export function watchMonthStart(client: QueryClient) {
  let known: Pick<Account, 'id' | 'monthStartDay'> | undefined;
  client.getQueryCache().subscribe(({type, query}) => {
    const [root] = query.queryKey as readonly unknown[];
    if ((type !== 'added' && type !== 'updated') || root !== CURRENT_ACCOUNT_KEY[0]) return;
    const account = query.state.data as Account | null | undefined;
    if (!account) return;
    const hasMoved = known?.id === account.id && known.monthStartDay !== account.monthStartDay;
    known = account;
    if (!hasMoved) return;
    for (const queryKey of [dashboardQueryKeys.root, merchantQueryKeys.root])
      void client.resetQueries({queryKey});
  });
}
