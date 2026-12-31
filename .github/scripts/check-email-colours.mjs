#!/usr/bin/env node

import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const postcss = createRequire(path.join(root, 'apps/web/package.json'))('postcss');

const APP_CSS = 'apps/web/src/design-values.css';
const EMAIL_COLOURS = 'apps/api/src/app/core/email/email-colours.ts';

const tokenOf = (name) => `--color-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

function appColours(css) {
  const light = {};
  const dark = {};
  const collect = (rule, colours) =>
    rule.each(({prop, value}) => {
      if (prop?.startsWith('--color-')) colours[prop] = value;
    });
  postcss.parse(css).walk((node) => {
    if (node.type === 'atrule' && node.name === 'theme' && node.params === 'static') collect(node, light);
    if (node.type === 'rule' && node.selector === '.dark' && node.parent.name !== 'media') collect(node, dark);
  });
  return {light, dark: {...light, ...dark}};
}

function resolve(token, colours) {
  const value = colours[token];
  const reference = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return reference ? resolve(reference, colours) : value;
}

export function checkEmailColours(css, emailColours) {
  const app = appColours(css);
  return Object.entries(emailColours).flatMap(([theme, colours]) =>
    Object.entries(colours).flatMap(([name, colour]) => {
      const token = tokenOf(name);
      const appColour = resolve(token, app[theme]);
      if (colour === appColour) return [];
      return `${theme} ${name} is ${colour} in emails and ${appColour ?? 'missing'} in the app (${token})`;
    }),
  );
}

async function main() {
  const {EMAIL_COLOURS: emailColours} = await import(path.join(root, EMAIL_COLOURS));
  const problems = checkEmailColours(readFileSync(path.join(root, APP_CSS), 'utf8'), emailColours);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`check-email-colours: make ${EMAIL_COLOURS} match ${APP_CSS}`);
    process.exitCode = 1;
  } else {
    console.log("check-email-colours: the emails use the app's colours");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
