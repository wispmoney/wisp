import {tanstackRouter} from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react-swc';
import type {ExampleAnswers} from '@wisp/contracts';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {type Plugin, defineConfig} from 'vite';

import {browserTargets} from './config/browser-targets';
import {licencesPlugin} from './config/licences';
import {SOURCE_ALIASES} from './config/source-aliases';
import {kindsOfRead} from './src/preview/reads';

const PAGE = 'preview/index.html';
const TODAYS_ANSWERS = 'https://app.wispmoney.com/api/example-answers';
const LEFT_OUT = path.resolve(import.meta.dirname, 'src/preview/left-out');
const LEFT_OUT_PARTS = {
  '@/components/shell/quick-search-provider': `${LEFT_OUT}.tsx`,
  '@/components/shell/details/details-host': `${LEFT_OUT}.tsx`,
  '@/components/shell/details/details-code': `${LEFT_OUT}-code.ts`,
  '@/features/notifications/components/device-alerts': `${LEFT_OUT}.tsx`,
};
const built = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, 'preview/answers.json'), 'utf8'),
) as ExampleAnswers;

const pageAtTheTop = (): Plugin => ({
  name: 'wisp-preview-page',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const page = bundle[PAGE];
    if (page) page.fileName = 'index.html';
  },
});

export default defineConfig({
  base: '/preview/',
  publicDir: false,
  plugins: [
    tanstackRouter({target: 'react', autoCodeSplitting: true}),
    react(),
    licencesPlugin(),
    pageAtTheTop(),
  ],
  define: {
    'import.meta.env.VITE_API_URL': '""',
    PREVIEW_ANSWERS: JSON.stringify({today: TODAYS_ANSWERS, kinds: kindsOfRead(built)}),
  },
  build: {
    target: browserTargets(),
    outDir: '../site/public/preview',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: path.resolve(import.meta.dirname, PAGE),
      output: {
        codeSplitting: {
          groups: [
            {name: 'first', tags: ['$initial'], priority: 1},
            {
              name: 'shared',
              minShareCount: 2,
              entriesAware: true,
              entriesAwareMergeThreshold: 4000,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {...LEFT_OUT_PARTS, ...SOURCE_ALIASES},
    dedupe: ['zod'],
  },
});
