#!/usr/bin/env node

import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {codeSegments} from './check-docs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ts = createRequire(path.join(here, '../../apps/web/package.json'))('typescript');

const NAMES_FILE = '.github/scripts/comment-names.json';
const FORMS =
  `open with an outside name from ${NAMES_FILE} ("Safari: …"), ` +
  'link a doc heading by its repo-root path (`docs/example.md, "Heading": <the rule>`), ' +
  'or delete the comment';

function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[mc]?ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function tsComments(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const ranges = new Map();
  const add = (found) => {
    for (const range of found ?? []) ranges.set(range.pos, range);
  };
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()));
    add(ts.getTrailingCommentRanges(text, node.getEnd()));
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  add(ts.getLeadingCommentRanges(text, source.endOfFileToken.getFullStart()));
  const comments = [];
  let previous = null;
  for (const range of [...ranges.values()].sort((a, b) => a.pos - b.pos)) {
    const comment = {
      line: lineOf(text, range.pos),
      text: text.slice(range.pos, range.end),
      code: '',
    };
    const lineStart = text.lastIndexOf('\n', range.pos - 1) + 1;
    const ownLine = text.slice(lineStart, range.pos).trim() === '';
    const single =
      ownLine &&
      range.kind === ts.SyntaxKind.SingleLineCommentTrivia &&
      directiveProblem(comment) === undefined;
    if (single && previous && /^[ \t]*\n[ \t]*$/.test(text.slice(previous.end, range.pos))) {
      comments.at(-1).text += `\n${comment.text}`;
    } else {
      comments.push(comment);
    }
    previous = single ? range : null;
  }
  return comments;
}

function markerIndex(line, marker) {
  let quote = null;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (line.startsWith(marker, index) && (index === 0 || /\s/.test(line[index - 1]))) {
      return index;
    }
  }
  return -1;
}

function lineComments(text, marker) {
  const comments = [];
  let previous = null;
  text.split('\n').forEach((line, index) => {
    const at = markerIndex(line, marker);
    if (at < 0) {
      previous = null;
      return;
    }
    const comment = {line: index + 1, text: line.slice(at), code: line.slice(0, at)};
    const own = comment.code.trim() === '' && directiveProblem(comment) === undefined;
    if (own && previous === index) {
      comments.at(-1).text += `\n${comment.text}`;
    } else {
      comments.push(comment);
    }
    previous = own ? index + 1 : null;
  });
  return comments;
}

function blockComments(text, pattern) {
  return [...text.matchAll(pattern)]
    .filter((match) => !/^["']/.test(match[0]))
    .map((match) => ({line: lineOf(text, match.index), text: match[0], code: ''}));
}

const LANGUAGES = [
  {files: /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, comments: (file, text) => tsComments(file, text)},
  {
    files:
      /(?:\.(?:sh|ya?ml|conf|toml|env|service|timer)|\.env\.[\w.-]+|\.env\.example|(?:^|\/)(?:Dockerfile[\w.-]*|Caddyfile|\.gitignore|\.dockerignore|\.prettierignore|\.gitattributes))$/,
    comments: (file, text) => lineComments(text, '#'),
  },
  {files: /\.sql$/, comments: (file, text) => lineComments(text, '--')},
  {
    files: /\.css$/,
    comments: (file, text) =>
      blockComments(text, /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\*[\s\S]*?\*\//g),
  },
  {files: /\.html$/, comments: (file, text) => blockComments(text, /<!--[\s\S]*?--!?>/g)},
  {
    files: /\.hbs$/,
    comments: (file, text) => blockComments(text, /<!--[\s\S]*?--!?>|\{\{![\s\S]*?\}\}/g),
  },
];

const NAME_OPENING = /^([A-Z][\w.&'+-]*(?: [\w.&'+-]+){0,2}):\s/;

function body(text) {
  return text
    .replace(/^(?:\/\*+|<!--|\{\{!(?:--)?)|(?:\*+\/|--!?>|(?:--)?\}\})$/g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:\/\/+|#+|--|\*(?!\/))?/, '').trim())
    .filter(Boolean);
}

const LINK =
  /^https:\/\/(?:github\.com\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d+|(?:www\.rfc-editor\.org|datatracker\.ietf\.org|[\w.-]+\.whatwg\.org|www\.w3\.org|tc39\.es)\/)\S*: \S/;
const DOC_LINK = /^(\S+\.md), "([^"]+)": \S/;

function headingsOf(text) {
  const fenced = new Set();
  for (const segment of codeSegments(text)) {
    if (segment.kind === 'block') fenced.add(segment.line);
  }
  const headings = new Set();
  text.split('\n').forEach((line, index) => {
    const heading = /^#{1,6}\s+(.+?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading && !fenced.has(index + 1)) headings.add(heading);
  });
  return headings;
}

function docLinkProblem([, doc, heading], {files, read, headings}) {
  if (/^\.\.?\//.test(doc))
    return `\`${doc}\` is relative: link a doc by its path from the repo root`;
  if (!files.has(doc))
    return `\`${doc}\` is not a tracked file: link a doc by its path from the repo root`;
  if (!headings.has(doc)) headings.set(doc, headingsOf(read(doc)));
  if (!headings.get(doc).has(heading)) return `\`${doc}\` has no heading "${heading}"`;
  return null;
}

const REASONED_DIRECTIVE =
  /^(?:\/\/|\/\*)\s*(?:eslint-(?:disable|enable)(?:-next-line|-line)?|@ts-expect-error)(?:\s|\*\/|$)/;
const DIRECTIVE = /^(?:\/\/\/\s*<reference\s|(?:\/\/|\/\*)\s*prettier-ignore\b)/;
const JSDOC_TYPE_TAG =
  /^@(?:type|param|returns?|typedef|template|satisfies|import|property|callback|this|enum)\s+\{.*\}(?:\s+[\w$.[\]=]+)?$/;
const CONTRACTS_SOURCE = /^packages\/contracts\/src\//;
const JS_FILE = /\.[mc]?jsx?$/;

const PINNED_ACTION = /\buses:\s*["']?[\w.-]+\/[\w./-]+@[0-9a-f]{40}["']?\s*$/;

function directiveProblem({text, code}) {
  if (REASONED_DIRECTIVE.test(text)) {
    return / -- \S/.test(text) ? null : 'give this directive a reason after ` -- `';
  }
  if (DIRECTIVE.test(text)) return null;
  if (code.trim() === '' && text.startsWith('#!')) return null;
  if (/^#\s*shellcheck\s/.test(text)) return null;
  if (PINNED_ACTION.test(code) && /^#\s*v\d[\w.-]*$/.test(text)) return null;
  return undefined;
}

function problemOf(comment, file, context) {
  const {names, used} = context;
  const directive = directiveProblem(comment);
  if (directive !== undefined) return directive;
  if (comment.text.startsWith('/**')) {
    if (CONTRACTS_SOURCE.test(file)) return null;
    if (JS_FILE.test(file) && body(comment.text).every((line) => JSDOC_TYPE_TAG.test(line)))
      return null;
  }
  const first = body(comment.text)[0] ?? '';
  if (LINK.test(first)) return null;
  const link = DOC_LINK.exec(first);
  if (link) return docLinkProblem(link, context);
  const name = names.find((entry) => first.startsWith(`${entry}: `));
  if (name !== undefined) {
    used.add(name);
    return null;
  }
  const opening = NAME_OPENING.exec(first)?.[1];
  if (opening)
    return `\`${opening}\` is not an outside name in ${NAMES_FILE}: add it there if Wisp doesn't own it, or ${FORMS}`;
  return FORMS;
}

export function checkComments({tracked, read, paths}) {
  const namesText = read(NAMES_FILE);
  const context = {
    names: JSON.parse(namesText),
    used: new Set(),
    files: new Set(tracked),
    read,
    headings: new Map(),
  };
  const problems = [];
  const prefixes = paths?.map((entry) => entry.replace(/\/+$/, ''));
  const chosen = (file) =>
    !prefixes || prefixes.some((entry) => file === entry || file.startsWith(`${entry}/`));
  for (const entry of prefixes ?? []) {
    if (!tracked.some((file) => file === entry || file.startsWith(`${entry}/`))) {
      problems.push({file: entry, line: 0, message: 'no tracked file is at or under this path'});
    }
  }
  for (const file of tracked.filter(chosen)) {
    const language = LANGUAGES.find(({files}) => files.test(file));
    if (!language) continue;
    for (const comment of language.comments(file, read(file))) {
      const message = problemOf(comment, file, context);
      if (message) problems.push({file, line: comment.line, message});
    }
  }
  if (!prefixes) {
    const lines = namesText.split('\n');
    for (const name of context.names.filter((entry) => !context.used.has(entry))) {
      problems.push({
        file: NAMES_FILE,
        line: lines.findIndex((line) => line.includes(JSON.stringify(name))) + 1,
        message: `\`${name}\` opens no comment: remove it from the list`,
      });
    }
  }
  return problems;
}

function main(argv) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
  const tracked = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'})
    .split('\0')
    .filter(Boolean);
  const paths =
    argv.length > 0 ? argv.map((arg) => path.relative(root, path.resolve(arg)) || '.') : undefined;
  const problems = checkComments({
    tracked,
    read: (file) => readFileSync(path.join(root, file), 'utf8'),
    paths: paths?.includes('.') ? undefined : paths,
  });
  const annotate = process.env.GITHUB_ACTIONS === 'true';
  const escapeData = (value) =>
    String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
  for (const {file, line, message} of problems) {
    console.error(
      annotate
        ? `::error file=${escapeProperty(file)},line=${line}::${escapeData(message)}`
        : `${file}:${line}: ${message}`,
    );
  }
  if (problems.length > 0) {
    console.error(`check-comments: ${problems.length} problem(s)`);
    process.exitCode = 1;
  } else {
    console.log('check-comments: every comment is in a checked form');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
