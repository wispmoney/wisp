import {readFileSync} from 'node:fs';
import path from 'node:path';
import type {Plugin} from 'vite';

/** The fonts Wisp serves, by npm package. Their licence (SIL Open Font License) asks that it travel with the fonts. */
const FONT_PACKAGES = {
  geist: '@fontsource-variable/geist',
  newsreader: '@fontsource-variable/newsreader',
  inter: '@fontsource-variable/inter',
} as const;

export function fontLicencesPlugin(): Plugin {
  return {
    name: 'wisp-font-licences',
    apply: 'build',
    generateBundle() {
      for (const [name, pkg] of Object.entries(FONT_PACKAGES)) {
        this.emitFile({
          type: 'asset',
          fileName: `licenses/${name}.txt`,
          source: readFileSync(path.resolve(import.meta.dirname, '../node_modules', pkg, 'LICENSE'), 'utf8'),
        });
      }
    },
  };
}
