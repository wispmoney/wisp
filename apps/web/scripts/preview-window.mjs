import {JSDOM} from 'jsdom';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';

export const WEB = path.resolve(import.meta.dirname, '..');
const IN_WINDOW = 'in-window';
const WINDOWS = {phone: [390, 760], tablet: [820, 900], wide: [1216, 800]};

export async function inEachWindow(entry, use) {
  const {build} = await import('vite');
  const code = await mkdtemp(path.join(tmpdir(), 'wisp-preview-'));
  const input = path.join(WEB, entry);
  try {
    await build({
      configFile: path.join(WEB, 'preview.config.ts'),
      logLevel: 'error',
      root: WEB,
      ssr: {noExternal: true},
      build: {
        ssr: input,
        outDir: code,
        rolldownOptions: {
          input,
          output: {entryFileNames: 'preview.mjs', codeSplitting: false},
        },
      },
    });
    for (const name of Object.keys(WINDOWS)) {
      const {stdout, stderr} = await promisify(execFile)(
        process.execPath,
        [process.argv[1], IN_WINDOW, name, path.join(code, 'preview.mjs')],
        {maxBuffer: 2 ** 26},
      );
      if (stderr) process.stderr.write(stderr);
      await use(name, stdout);
    }
  } finally {
    await rm(code, {recursive: true});
  }
}

export const isInWindow = process.argv[2] === IN_WINDOW;

export async function runInWindow(run) {
  const [name, code] = process.argv.slice(3);
  openWindow(name);
  const preview = await import(pathToFileURL(code).href);
  const answers = JSON.parse(await readFile(path.join(WEB, 'preview/answers.json'), 'utf8'));
  process.stdout.write(await run(preview, answers, name), () => process.exit(0));
}

function openWindow(name) {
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
}

function matchesWindow(query, width, height) {
  return query.split(' and ').every((part) => {
    if (/max-width/.test(part)) return width <= Number(/([\d.]+)px/.exec(part)[1]);
    const [, side, sign, size, unit] =
      /\((width|height) (>=|<) ([\d.]+)(px|rem)\)/.exec(part) ?? [];
    const [, pointer] = /pointer: (coarse|fine)/.exec(part) ?? [];
    if (pointer) return (pointer === 'coarse') === width < 1000;
    if (/prefers-reduced-motion: reduce/.test(part)) return true;
    if (/display-mode/.test(part)) return false;
    if (!side) throw new Error(`The drawn preview can't answer the media query ${query}.`);
    const limit = Number(size) * (unit === 'rem' ? 16 : 1);
    const now = side === 'width' ? width : height;
    return sign === '>=' ? now >= limit : now < limit;
  });
}
