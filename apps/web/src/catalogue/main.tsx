import '@fontsource-variable/geist';
import '@fontsource-variable/newsreader/opsz.css';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import React from 'react';
import ReactDOM from 'react-dom/client';

import {Notices} from '@/components/core/notices';
import {bankLogoQueryOptions} from '@/features/banking/api/bank-logo';
import {ignoreDoublePresses} from '@/utils/double-press';
import {startFont} from '@/utils/start-font';

import '../assets/fonts/fonts.css';
import '../index.css';
import {Catalogue} from './catalogue';
import {forceStates} from './force-states';
import {SAMPLE_BANK_LOGO, SAMPLE_BANK_LOGO_URL} from './sample-logos';
import {OfflineFailedLoads} from './shared-rows';

forceStates();
ignoreDoublePresses();
const params = new URLSearchParams(location.search);
const theme = params.get('theme');
document.documentElement.classList.toggle('dark', theme === 'dark');
const offline = params.has('offline');
if (offline) Object.defineProperty(navigator, 'onLine', {get: () => false});

const queryClient = new QueryClient();
queryClient.setQueryData(bankLogoQueryOptions(SAMPLE_BANK_LOGO.metadataUrl).queryKey, {
  url: SAMPLE_BANK_LOGO_URL,
});

const router = createRouter({
  routeTree: createRootRoute({component: offline ? OfflineFailedLoads : Catalogue}),
  history: createMemoryHistory(),
});

void startFont('Newsreader Variable').then(() =>
  ReactDOM.createRoot(document.getElementById('catalogue')!).render(
    <React.StrictMode>
      <Notices aboveDock={!params.has('logged-out')} />
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </React.StrictMode>,
  ),
);
