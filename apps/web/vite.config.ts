import {tanstackRouter} from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import {type Plugin, defineConfig, loadEnv} from 'vite';

import {PWA_ICONS} from './config/app-icons';
import {browserTargets} from './config/browser-targets';
import {fontLicencesPlugin} from './config/font-licences';
import {offlineShellPlugin} from './config/offline-shell';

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
          'A read-only view of your bank accounts: balances, transactions and where your money goes.',
        start_url: basePath,
        scope: basePath,
        display: 'standalone',
        background_color: '#F1F1F3',
        // No theme_color: Android colours an installed app's navigation bar with it, and it has no dark variant, so
        // without it the bar follows the phone's light or dark setting. The page's theme-color tags set the status bar.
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

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const basePath = env.VITE_BASE_PATH || '/';

  return {
    base: basePath,
    plugins: [
      // Must run before the React transform so it can split each route into its own chunk.
      tanstackRouter({target: 'react', autoCodeSplitting: true}),
      react(),
      pwaManifestPlugin(basePath),
      offlineShellPlugin(basePath),
      fontLicencesPlugin(),
    ],
    // Hidden: the production image uploads the maps to the error tracker and serves none of them.
    build: {target: browserTargets(), sourcemap: 'hidden'},
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
        '@wisp/contracts': path.resolve(import.meta.dirname, '../../packages/contracts/src'),
      },
    },
  };
});
