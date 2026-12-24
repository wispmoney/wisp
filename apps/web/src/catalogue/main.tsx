import '@fontsource-variable/geist';
import '@fontsource-variable/newsreader/opsz.css';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import React from 'react';
import ReactDOM from 'react-dom/client';

import {NoticeProvider} from '@/components/core/notice';

import '../assets/fonts/fonts.css';
import '../index.css';
import {Catalogue} from './catalogue';
import {forceStates} from './force-states';

forceStates();
const theme = new URLSearchParams(location.search).get('theme');
document.documentElement.classList.toggle('dark', theme === 'dark');

const router = createRouter({
  routeTree: createRootRoute({component: Catalogue}),
  history: createMemoryHistory(),
});

ReactDOM.createRoot(document.getElementById('catalogue')!).render(
  <React.StrictMode>
    <NoticeProvider>
      <RouterProvider router={router} />
    </NoticeProvider>
  </React.StrictMode>,
);
