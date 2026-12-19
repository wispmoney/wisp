import '@fontsource-variable/geist';
import '@fontsource-variable/newsreader/opsz.css';
import React from 'react';
import ReactDOM from 'react-dom/client';

import {NoticeProvider} from '@/components/core/notice';

import '../index.css';
import {Catalogue} from './catalogue';
import {forceStates} from './force-states';

forceStates();
const theme = new URLSearchParams(location.search).get('theme');
document.documentElement.classList.toggle('dark', theme === 'dark');

ReactDOM.createRoot(document.getElementById('catalogue')!).render(
  <React.StrictMode>
    <NoticeProvider>
      <Catalogue />
    </NoticeProvider>
  </React.StrictMode>,
);
