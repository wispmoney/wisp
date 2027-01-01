import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {RouterProvider, createMemoryHistory, createRouter} from '@tanstack/react-router';

import {Notices} from '@/components/core/notices';
import type {NavItem} from '@/components/shell/nav-items';
import {WaitsForNothing} from '@/hooks/use-is-in-time';
import {Route as Root} from '@/routes/__root';
import {Route as Accounts} from '@/routes/accounts/index';
import {Route as Home} from '@/routes/index';
import {Route as Transactions} from '@/routes/transactions/index';
import {Route as Trends} from '@/routes/trends/index';
import {Route as Upcoming} from '@/routes/upcoming/index';
import {keepPageScrollForBack} from '@/utils/page-scroller';

const getParentRoute = () => Root;
const placed = (route: typeof Home, path: string) =>
  route.update({id: path, path, getParentRoute} as never);

const routeTree = Root.addChildren([
  placed(Home, '/'),
  placed(Transactions as never, '/transactions/'),
  placed(Trends as never, '/trends/'),
  placed(Upcoming as never, '/upcoming/'),
  placed(Accounts as never, '/accounts/'),
]);

export async function startPreview(screen: NavItem['to'] = '/') {
  const router = createRouter({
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
