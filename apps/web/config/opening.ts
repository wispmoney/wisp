import {createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {type InlineConfig, type Plugin, type ResolvedConfig, type Rolldown, build} from 'vite';

type Markup = {shell: string; pages: Record<string, string>};

const FOLDER = path.resolve(import.meta.dirname, '../src/components/shell/opening');
const ROOT = '<div id="root"></div>';

const ROUTES: Record<string, string> = {
  home: 'index.tsx',
  transactions: 'transactions/index.tsx',
  trends: 'trends/index.tsx',
  upcoming: 'upcoming/index.tsx',
  accounts: 'accounts/index.tsx',
  settings: 'settings/route.tsx',
  section: 'settings/route.tsx',
  login: 'login.tsx',
  signup: 'signup.tsx',
};

const sameAsPage = ({root, mode, base, resolve}: ResolvedConfig): InlineConfig => ({
  configFile: false,
  logLevel: 'error',
  root,
  mode,
  base,
  publicDir: false,
  resolve: {alias: resolve.alias, dedupe: resolve.dedupe},
});

async function drawnPages(config: ResolvedConfig): Promise<Markup> {
  const outDir = await mkdtemp(path.join(tmpdir(), 'wisp-opening-'));
  try {
    await build({
      ...sameAsPage(config),
      ssr: {noExternal: true},
      build: {
        ssr: path.join(FOLDER, 'opening-markup.tsx'),
        outDir,
        emptyOutDir: true,
        rolldownOptions: {output: {entryFileNames: 'markup.mjs', codeSplitting: false}},
      },
    });
    const {openingMarkup} = (await import(pathToFileURL(path.join(outDir, 'markup.mjs')).href)) as {
      openingMarkup: () => Markup;
    };
    return openingMarkup();
  } finally {
    await rm(outDir, {recursive: true});
  }
}

async function starter(config: ResolvedConfig) {
  const result = (await build({
    ...sameAsPage(config),
    build: {
      write: false,
      target: config.build.target as string[],
      lib: {
        entry: path.join(FOLDER, 'start-opening.ts'),
        formats: ['iife'],
        name: 'opening',
      },
    },
  })) as Rolldown.RolldownOutput[];
  return result[0].output[0].code;
}

function codeOf(route: string, bundle: Rolldown.OutputBundle) {
  const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
  const withImports = (chunk: Rolldown.OutputChunk, found = new Set<string>()) => {
    if (found.has(chunk.fileName)) return found;
    found.add(chunk.fileName);
    for (const file of chunk.imports) {
      const next = bundle[file];
      if (next?.type === 'chunk') withImports(next, found);
    }
    return found;
  };
  const page = chunks.find(({facadeModuleId}) =>
    facadeModuleId?.includes(`/src/routes/${route}?tsr-split=component`),
  );
  if (!page) throw new Error(`No chunk holds the page of src/routes/${route}.`);
  const loadedAnyway = new Set(
    chunks.filter(({isEntry}) => isEntry).flatMap((entry) => [...withImports(entry)]),
  );
  return [...withImports(page)].filter((file) => !loadedAnyway.has(file));
}

function sayingLongValuesOnce({shell, pages}: Markup) {
  const long: string[] = [];
  const shorter = (markup: string) =>
    markup.replace(/(?<==")[^"]{12,}(?=")/g, (value) => {
      if (!long.includes(value)) long.push(value);
      return `~${long.indexOf(value)}`;
    });
  return {
    shell: shorter(shell),
    pages: Object.fromEntries(Object.entries(pages).map(([kind, page]) => [kind, shorter(page)])),
    long,
  };
}

// apps/web/docs/env-boundaries.md, "The first frame": a script draws the page's frame before the app's code runs.
export function openingPlugin(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'wisp-opening',
    apply: 'build',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    async generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('The opening is missing index.html.');
      const html = String(page.source);
      if (!html.includes(ROOT)) throw new Error(`index.html has no ${ROOT}.`);
      const {base} = config;
      const [markup, start] = await Promise.all([drawnPages(config), starter(config)]);
      const code = Object.entries(ROUTES).map(
        ([kind, route]) => [kind, codeOf(route, bundle)] as const,
      );
      const files = [...new Set(code.flatMap(([, names]) => names))];
      const opening = {
        ...sayingLongValuesOnce(markup),
        base,
        sessionUrl: `${config.env.VITE_API_URL}/accounts/me`,
        files,
        code: Object.fromEntries(
          code.map(([kind, names]) => [kind, names.map((name) => files.indexOf(name))]),
        ),
      };
      const source = `(function(){${start}opening.startOpening(${JSON.stringify(opening)})})();`;
      const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
      const fileName = `assets/opening-${hash}.js`;
      this.emitFile({type: 'asset', fileName, source});
      page.source = html.replace(ROOT, `${ROOT}\n    <script src="${base}${fileName}"></script>`);
    },
  };
}
