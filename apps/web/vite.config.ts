import babel from '@rolldown/plugin-babel';
import {tanstackRouter} from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react-swc';
import {type Plugin, defineConfig, loadEnv} from 'vite';

import {PWA_ICONS} from './config/app-icons';
import {browserTargets} from './config/browser-targets';
import {fontLicencesPlugin} from './config/font-licences';
import {offlineShellPlugin} from './config/offline-shell';
import {openingPlugin} from './config/opening';
import {SOURCE_ALIASES} from './config/source-aliases';

function pwaManifestPlugin(basePath: string): Plugin {
  return {
    name: 'wisp-pwa-manifest',
    generateBundle() {
      const icon = (name: string) => `${basePath}${name}`;
      const manifest = {
        name: 'Wisp',
        short_name: 'Wisp',
        id: basePath,
        description:
          'Your bank accounts in one place: balances, transactions and where your money goes.',
        start_url: basePath,
        scope: basePath,
        display: 'standalone',
        background_color: '#FFFDFC',
        // apps/web/docs/pwa.md, "Where the manifest comes from": no theme_color, so Android's navigation bar follows the phone's light or dark setting.
        icons: PWA_ICONS.map(({file, sizes, purpose}) => ({
          src: icon(file),
          sizes,
          type: 'image/png',
          purpose,
        })),
      };

      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

const reactCompiler = () =>
  babel({
    plugins: ['babel-plugin-react-compiler'],
    exclude: [/[/\\]node_modules[/\\]/, /^\0/, /packages\/contracts/, /routeTree\.gen/],
    parallel: true,
  });

const RUNNING_CODE = /assets\/index-[^/]+\.js$/;

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const basePath = env.VITE_BASE_PATH || '/';

  return {
    base: basePath,
    plugins: [
      // TanStack Router: its plugin must run before the React plugin to split each route into its own chunk.
      tanstackRouter({target: 'react', autoCodeSplitting: true}),
      process.env.REACT_COMPILER !== 'off' && reactCompiler(),
      react(),
      pwaManifestPlugin(basePath),
      openingPlugin(),
      offlineShellPlugin(basePath),
      fontLicencesPlugin(),
    ],
    // apps/web/docs/env-boundaries.md, "Production image": source maps stay out of the served files.
    build: {
      target: browserTargets(),
      sourcemap: 'hidden',
      modulePreload: {
        // Safari: fetches the running code again when a lazy chunk lists it.
        resolveDependencies: (_file, files, {hostType}) =>
          hostType === 'js' ? files.filter((file) => !RUNNING_CODE.test(file)) : files,
      },
      rolldownOptions: {
        output: {
          chunkFileNames: ({name}) =>
            `assets/${name.startsWith('shared') ? 'shared' : '[name]'}-[hash].js`,
          // apps/web/docs/env-boundaries.md, "Production image": pieces of shared code under 4 KB are merged.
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
    resolve: {alias: SOURCE_ALIASES, dedupe: ['zod']},
  };
});
