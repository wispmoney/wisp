import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import {defineConfig, envField} from 'astro/config';

import {WEB_ALIASES, webFontLicencesPlugin, webPicturesPlugin} from './config/web-app';

const setting = () => envField.boolean({context: 'server', access: 'public', default: false});

export default defineConfig({
  site: 'https://wispmoney.com',
  output: 'static',
  trailingSlash: 'never',
  build: {format: 'file'},
  env: {schema: {SIGN_UP_OPEN: setting(), BANK_SYNC_LIVE: setting()}},
  integrations: [react(), sitemap({filter: (page) => new URL(page).pathname !== '/busy'})],
  vite: {
    plugins: [webPicturesPlugin(), webFontLicencesPlugin(), tailwindcss()],
    resolve: {alias: WEB_ALIASES, dedupe: ['react', 'react-dom']},
    build: {assetsInlineLimit: 0},
  },
});
