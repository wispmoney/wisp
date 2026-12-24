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

import {NoticeProvider} from '@/components/core/notice';
import {Toaster} from '@/components/ui/sonner';

import '../assets/fonts/fonts.css';
import '../index.css';
import {Catalogue} from './catalogue';
import {forceStates} from './force-states';
import {OfflineFailedLoads} from './shared-rows';

forceStates();
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const offline = params.has('offline');
if (offline) Object.defineProperty(navigator, 'onLine', {get: () => false});

const router = createRouter({
  routeTree: createRootRoute({component: offline ? OfflineFailedLoads : Catalogue}),
  history: createMemoryHistory(),
});

ReactDOM.createRoot(document.getElementById('catalogue')!).render(
  <React.StrictMode>
    <NoticeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>
    </NoticeProvider>
  </React.StrictMode>,
);
