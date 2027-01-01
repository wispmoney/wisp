import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

import {WEB, inEachWindow, openWindow} from './preview-window.mjs';

const PLACE = '<template id="stills"></template>';

const [, self, target, name, code] = process.argv;
if (target === 'in-window') await drawOne();
else await drawAll(path.join(target, 'index.html'));

async function drawAll(page) {
  let stills = '';
  await inEachWindow(self, 'src/preview/still.tsx', (drawn, html) => {
    stills += `<div data-still="${drawn}" inert>${html}</div>`;
  });
  await writeFile(
    page,
    replaceIn(await readFile(page, 'utf8'), PLACE, () => stills),
  );
}

async function drawOne() {
  openWindow(name);
  const {drawStill} = await import(pathToFileURL(code).href);
  const answers = JSON.parse(await readFile(path.join(WEB, 'preview/answers.json'), 'utf8'));
  const html = await drawStill(name, answers);
  const drawn = name === 'phone' ? highlightFirstOfFourTabs(html) : html;
  process.stdout.write(drawn, () => process.exit(0));
}

function highlightFirstOfFourTabs(html) {
  return replaceIn(
    html,
    /(<span) hidden=""( data-tab-highlight=""[^>]*><span class="[^"]*")/,
    '$1$2 style="translate: -75%"',
  );
}

function replaceIn(html, part, replacement) {
  const replaced = html.replace(part, replacement);
  if (replaced === html) throw new Error(`The drawn preview has no ${part}.`);
  return replaced;
}
