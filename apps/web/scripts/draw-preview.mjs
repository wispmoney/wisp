import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

import {inEachWindow, isInWindow, runInWindow} from './preview-window.mjs';

const PLACE = '<template id="stills"></template>';

if (isInWindow) await runInWindow(drawOne);
else await drawAll(path.join(process.argv[2], 'index.html'));

async function drawAll(page) {
  let stills = '';
  await inEachWindow('src/preview/still.tsx', (drawn, html) => {
    stills += `<div data-still="${drawn}" inert>${html}</div>`;
  });
  await writeFile(
    page,
    replaceIn(await readFile(page, 'utf8'), PLACE, () => stills),
  );
}

async function drawOne({drawStill}, answers, name) {
  const html = await drawStill(name, answers);
  return name === 'phone' ? highlightFirstOfFourTabs(html) : html;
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
