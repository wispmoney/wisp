import {JSDOM} from 'jsdom';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

const WEB = path.resolve(import.meta.dirname, '..');
const WINDOWS = {phone: [390, 760], tablet: [820, 900], wide: [1216, 800]};

const [, self, mode, ...args] = process.argv;
if (mode === 'one') await drawOne(...args);
else await drawAll(mode);

async function drawAll(outDir) {
  const {build} = await import('vite');
  const code = await mkdtemp(path.join(tmpdir(), 'wisp-still-'));
  try {
    await build({
      configFile: path.join(WEB, 'preview.config.ts'),
      logLevel: 'error',
      root: WEB,
      ssr: {noExternal: true},
      build: {
        ssr: path.join(WEB, 'src/preview/still.tsx'),
        outDir: code,
        rolldownOptions: {
          input: path.join(WEB, 'src/preview/still.tsx'),
          output: {entryFileNames: 'still.mjs', codeSplitting: false},
        },
      },
    });
    const page = path.join(outDir, 'index.html');
    let stills = '';
    for (const name of Object.keys(WINDOWS)) {
      const file = path.join(code, `${name}.html`);
      const {stderr} = await promisify(execFile)(process.execPath, [
        self,
        'one',
        name,
        path.join(code, 'still.mjs'),
        path.join(WEB, 'preview/answers.json'),
        file,
      ]);
      if (stderr) process.stderr.write(stderr);
      stills += `<div data-still="${name}" inert>${await readFile(file, 'utf8')}</div>`;
    }
    await writeFile(
      page,
      (await readFile(page, 'utf8')).replace('<template id="stills"></template>', () => stills),
    );
  } finally {
    await rm(code, {recursive: true});
  }
}

async function drawOne(name, still, answers, out) {
  const [width, height] = WINDOWS[name];
  const {window} = new JSDOM(
    '<!doctype html><html class="dark"><body><div id="live"></div></body></html>',
    {
      url: 'https://preview.invalid/',
      pretendToBeVisual: true,
    },
  );
  Object.assign(window, {
    innerWidth: width,
    innerHeight: height,
    matchMedia: (query) => ({
      matches: matchesWindow(query, width, height),
      addEventListener() {},
      removeEventListener() {},
    }),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  window.document.fonts = {load: async () => [], check: () => true, ready: Promise.resolve()};
  window.Element.prototype.getAnimations = () => [];
  window.Element.prototype.scrollTo = () => {};
  for (const key of Object.getOwnPropertyNames(window))
    if (!(key in globalThis)) globalThis[key] = window[key];
  for (const key of [
    'window',
    'document',
    'navigator',
    'location',
    'localStorage',
    'sessionStorage',
    'Event',
    'CustomEvent',
    'EventTarget',
    'addEventListener',
    'removeEventListener',
    'dispatchEvent',
  ])
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? globalThis : window[key],
      configurable: true,
      writable: true,
    });
  for (const key of ['addEventListener', 'removeEventListener', 'dispatchEvent'])
    globalThis[key] = window[key].bind(window);
  const {drawStill} = await import(pathToFileURL(still).href);
  const html = await drawStill(name, JSON.parse(await readFile(answers, 'utf8')));
  await writeFile(out, highlightFirstOfFourTabs(html));
  process.exit(0);
}

function highlightFirstOfFourTabs(html) {
  return html.replace(
    /(<span) hidden=""( data-tab-highlight=""[^>]*><span class="[^"]*")/,
    '$1$2 style="translate: -75%"',
  );
}

function matchesWindow(query, width, height) {
  return query.split(' and ').every((part) => {
    if (/max-width/.test(part)) return width <= Number(/([\d.]+)px/.exec(part)[1]);
    const [, side, sign, size, unit] =
      /\((width|height) (>=|<) ([\d.]+)(px|rem)\)/.exec(part) ?? [];
    if (!side) return /coarse/.test(part) ? width < 1000 : /reduced-motion/.test(part);
    const limit = Number(size) * (unit === 'rem' ? 16 : 1);
    const now = side === 'width' ? width : height;
    return sign === '>=' ? now >= limit : now < limit;
  });
}
