import {readFileSync} from 'node:fs';
import path from 'node:path';
import type {Plugin} from 'vite';

// SIL Open Font License: the licence travels with the fonts, and flag-icons' (MIT) with the flags.
const PACKAGES = {
  geist: '@fontsource-variable/geist',
  newsreader: '@fontsource-variable/newsreader',
  'inter-greek': '@fontsource-variable/inter',
  'flag-icons': 'flag-icons',
} as const;

export function licencesPlugin(): Plugin {
  return {
    name: 'wisp-licences',
    apply: 'build',
    generateBundle() {
      for (const [name, pkg] of Object.entries(PACKAGES)) {
        this.emitFile({
          type: 'asset',
          fileName: `licenses/${name}.txt`,
          source: readFileSync(
            path.resolve(import.meta.dirname, '../node_modules', pkg, 'LICENSE'),
            'utf8',
          ),
        });
      }
    },
  };
}
