import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {RouterProvider, createMemoryHistory, createRouter} from '@tanstack/react-router';

import {Notices} from '@/components/core/notices';
import type {NavItem} from '@/components/shell/nav-items';
import {ROUTER_SETTINGS} from '@/components/shell/router-settings';
import {WaitsForNothing} from '@/hooks/use-is-in-time';
import {Route as Root} from '@/routes/__root';
import {Route as Accounts} from '@/routes/accounts/index';
import {Route as Home} from '@/routes/index';
import {Route as Transactions} from '@/routes/transactions/index';
import {Route as Trends} from '@/routes/trends/index';
import {Route as Upcoming} from '@/routes/upcoming/index';
import {keepPageScrollForBack} from '@/utils/page-scroller';

const PAGES: Record<NavItem['to'], unknown> = {
  '/': Home,
  '/transactions': Transactions,
  '/trends': Trends,
  '/upcoming': Upcoming,
  '/accounts': Accounts,
};

const routeTree = Root.addChildren(
  Object.entries(PAGES).map(([screen, page]) => {
    const path = screen === '/' ? screen : `${screen}/`;
    return (page as typeof Home).update({id: path, path, getParentRoute: () => Root} as never);
  }),
);

export async function startPreview(screen: NavItem['to'] = '/') {
  const router = createRouter({
    ...ROUTER_SETTINGS,
    routeTree,
    history: createMemoryHistory({initialEntries: [screen]}),
    context: {
      isAuthenticated: true,
      isEmailVerified: true,
      shownLocation: () => router.state.resolvedLocation,
    },
  });
  keepPageScrollForBack(router);
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  await router.load();
  return (
    <WaitsForNothing value={true}>
      <QueryClientProvider client={client}>
        <Notices aboveDock />
        <RouterProvider router={router as never} />
      </QueryClientProvider>
    </WaitsForNothing>
  );
}
