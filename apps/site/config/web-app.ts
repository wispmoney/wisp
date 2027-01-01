import path from 'node:path';
import type {Plugin} from 'vite';

import {licencesPlugin} from '../../web/config/licences';

const CONTRACTS = path.resolve(import.meta.dirname, '../../../packages/contracts/src');
const WEB_SOURCE = path.resolve(import.meta.dirname, '../../web/src');

export const WEB_ALIASES = {
  '@': WEB_SOURCE,
  '@wisp/contracts': CONTRACTS,
  zod: path.resolve(import.meta.dirname, '../node_modules/zod'),
  '@tanstack/react-router': path.resolve(import.meta.dirname, '../src/link.tsx'),
};

// Astro: an imported SVG is a component, where Vite gives the web app its address.
export function webPicturesPlugin(): Plugin {
  return {
    name: 'wisp-web-pictures',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.endsWith('.svg') || !importer?.startsWith(WEB_SOURCE)) return null;
      const picture = await this.resolve(source, importer, {...options, skipSelf: true});
      return picture && `${picture.id}?url`;
    },
  };
}

// Vite: each app installs its own copy, and TypeScript holds their plugin types for different ones.
export const webLicencesPlugin = () => licencesPlugin() as Plugin;
