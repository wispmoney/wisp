#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import path from 'node:path';

import {runChecker} from './checker.mjs';

const posix = path.posix;

export function globToRegExp(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      if (i === glob.length - 2 && source.endsWith('/')) {
        source = `${source.slice(0, -1)}(?:/.*)?`;
        i += 1;
      } else if (glob[i + 2] === '/') {
        source += '(?:.*/)?';
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

const matchesAny = (file, globs = []) => globs.some((glob) => globToRegExp(glob).test(file));

export function countWords(text) {
  return text.split(/[ \t\n\v\f\r]+/).filter(Boolean).length;
}

function validateConfig(config) {
  const errors = [];
  if (!Array.isArray(config.docs) || config.docs.length === 0) {
    errors.push('`docs` must list the globs of the living docs');
  }
  if (!Number.isInteger(config.defaultBudget) || config.defaultBudget <= 0) {
    errors.push('`defaultBudget` must be a positive integer');
  }
  for (const [index, budget] of (config.budgets ?? []).entries()) {
    if (typeof budget.pattern !== 'string' || !Number.isInteger(budget.words)) {
      errors.push(`budgets[${index}] needs a string \`pattern\` and an integer \`words\``);
    }
  }
  for (const [file, override] of Object.entries(config.overrides ?? {})) {
    if (!Number.isInteger(override?.words)) {
      errors.push(`override for ${file} needs an integer \`words\``);
    }
    if (typeof override?.reason !== 'string' || override.reason.trim() === '') {
      errors.push(`override for ${file} needs a one-line \`reason\``);
    }
  }
  if (!Number.isInteger(config.glossaryEntryWords)) {
    errors.push('`glossaryEntryWords` must be an integer');
  }
  for (const [index, entry] of (config.allowMissing ?? []).entries()) {
    if (!Array.isArray(entry?.paths) || entry.paths.length === 0) {
      errors.push(`allowMissing[${index}] needs a list of \`paths\` globs`);
    }
    if (entry?.docs !== undefined && !Array.isArray(entry.docs)) {
      errors.push(`allowMissing[${index}].docs must be a list of globs`);
    }
    if (typeof entry?.reason !== 'string' || entry.reason.trim() === '') {
      errors.push(`allowMissing[${index}] needs a one-line \`reason\``);
    }
  }
  return errors;
}

const RAISE_WITH_ROOM = 'shorten it, or raise that number to a multiple of 250 with 100 words to spare';

function overLimit(doc, words, limit) {
  const message = `${words} words is over its ${limit}`;
  return posix.basename(doc) === 'AGENTS.md' ? message : `${message}: ${RAISE_WITH_ROOM}`;
}

function baseBudget(file, config) {
  const rule = (config.budgets ?? []).find((budget) => globToRegExp(budget.pattern).test(file));
  return rule ? rule.words : config.defaultBudget;
}

function glossaryEntries(text) {
  const entries = [];
  let entry = null;
  for (const [index, line] of text.split('\n').entries()) {
    const term = /^\*\*([^*]+)\*\*:(.*)$/.exec(line);
    if (term) {
      entry = {term: term[1], line: index + 1, words: countWords(term[2])};
      entries.push(entry);
    } else if (/^#+ /.test(line)) {
      entry = null;
    } else if (entry && !line.startsWith('_Avoid_:')) {
      entry.words += countWords(line);
    }
  }
  return entries;
}

function isSkippedToken(token) {
  return (
    /\s/.test(token) ||
    token.includes('<') ||
    token.includes('*') ||
    token.includes('...') ||
    token.includes('…') ||
    /^[a-z][a-z0-9+.-]*:\/\//i.test(token)
  );
}

function isOutsideRepo(token) {
  return (
    /^[/~$]/.test(token) ||
    /^@[\w.-]+\/[\w.-]+$/.test(token) ||
    /^[A-Za-z_][A-Za-z0-9_]*=/.test(token)
  );
}

function isPathToken(token, extensions) {
  if (isSkippedToken(token) || isOutsideRepo(token)) return false;
  if (token.includes('/')) return true;
  return extensions.some((extension) => token.endsWith(extension) && token !== extension);
}

function callName(token) {
  return /^([A-Za-z_$][\w$]*)\([^\s`]*\)$/.exec(token)?.[1] ?? null;
}

export function* codeSegments(text) {
  const lines = text.split('\n');
  let fence = null;
  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      // CommonMark: a closing fence is the opening fence's character alone, at least as many, with no info string.
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        fence = null;
      } else {
        yield {kind: 'block', text: line, line: lineNumber};
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    const spans = /(`+)(?!`)(.+?)(?<!`)\1(?!`)/g;
    for (const match of line.matchAll(spans)) {
      yield {kind: 'span', text: match[2].trim(), line: lineNumber};
    }
  }
}

function* npmScripts(text) {
  const command =
    /\bnpm((?:\s+(?:--prefix(?:=|\s+)\S+|-{1,2}[\w-]+(?:=\S+)?))*)\s+run(?:-script)?\s+([^\s`'"]+)/g;
  for (const match of text.matchAll(command)) {
    const prefix = /--prefix(?:=|\s+)(\S+)/.exec(match[1])?.[1];
    yield {prefix, script: match[2]};
  }
}

export function checkDocs({tracked, read, config}) {
  const problems = validateConfig(config).map((message) => ({file: 'config', line: 0, message}));
  if (problems.length > 0) return problems;

  const files = new Set(tracked);
  const directories = new Set(['.']);
  for (const file of tracked) {
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) {
      directories.add(dir);
    }
  }
  const exists = (candidate) => {
    const normal = posix.normalize(candidate).replace(/\/$/, '');
    if (normal.startsWith('../') || normal === '..') return false;
    return files.has(normal) || directories.has(normal);
  };
  const packageCache = new Map();
  const scriptsOf = (dir) => {
    const file = posix.join(dir, 'package.json');
    if (!files.has(file)) return null;
    if (!packageCache.has(file)) {
      packageCache.set(file, JSON.parse(read(file)).scripts ?? {});
    }
    return packageCache.get(file);
  };
  const appDirOf = (docDir) => {
    for (let dir = docDir; ; dir = posix.dirname(dir)) {
      if (files.has(posix.join(dir, 'package.json'))) return dir;
      if (dir === '.') return null;
    }
  };

  const extensions = config.extensions ?? [];
  let codeWords = null;
  const inCode = (name) => {
    if (codeWords === null) {
      codeWords = new Set();
      const code = extensions.filter((extension) => extension !== '.md');
      for (const file of tracked) {
        if (!code.some((extension) => file.endsWith(extension))) continue;
        for (const word of read(file).match(/[A-Za-z_$][\w$]*/g) ?? []) codeWords.add(word);
      }
    }
    return codeWords.has(name);
  };
  const allowMissing = (config.allowMissing ?? []).map((entry) => ({...entry, used: false}));
  const overrides = config.overrides ?? {};
  const docs = tracked.filter((file) => matchesAny(file, config.docs)).sort();

  for (const file of Object.keys(overrides)) {
    if (!docs.includes(file)) {
      problems.push({file: 'config', line: 0, message: `override for ${file}: not a living doc`});
    }
  }

  for (const doc of docs) {
    const text = read(doc);
    const docDir = posix.dirname(doc);
    const appDir = appDirOf(docDir);
    const report = (line, message) => problems.push({file: doc, line, message});

    const words = countWords(text);
    const budget = baseBudget(doc, config);
    const override = overrides[doc];
    if (override) {
      if (words <= budget) {
        report(1, `${words} words is within the ${budget}-word budget: remove its override`);
      } else if (words > override.words) {
        report(1, overLimit(doc, words, `${override.words}-word override`));
      }
    } else if (words > budget) {
      report(1, overLimit(doc, words, `${budget}-word budget`));
    }

    for (const entry of doc === 'GLOSSARY.md' ? glossaryEntries(text) : []) {
      if (entry.words > config.glossaryEntryWords) {
        report(
          entry.line,
          `"${entry.term}" has ${entry.words} words, over the limit of ${config.glossaryEntryWords} for an entry: ` +
            'keep what the term is and move its rules to the doc for their area',
        );
      }
    }

    for (const segment of codeSegments(text)) {
      for (const {prefix, script} of npmScripts(segment.text)) {
        if (isSkippedToken(script) || script.includes('$')) continue;
        let dir = appDir;
        if (prefix !== undefined) {
          const fromRoot = posix.normalize(prefix);
          dir = scriptsOf(fromRoot) ? fromRoot : posix.normalize(posix.join(docDir, prefix));
        }
        const scripts = dir === null ? null : scriptsOf(dir);
        if (!scripts) {
          report(segment.line, `\`npm run ${script}\`: no package.json for ${prefix ?? doc}`);
        } else if (!Object.hasOwn(scripts, script)) {
          report(
            segment.line,
            `\`npm run ${script}\`: no such script in ${posix.join(dir, 'package.json')}`,
          );
        }
      }

      if (segment.kind !== 'span') continue;
      const call = callName(segment.text);
      if (call !== null) {
        if (!inCode(call)) {
          report(segment.line, `\`${segment.text}\`: no code file names \`${call}\``);
        }
        continue;
      }
      if (!isPathToken(segment.text, extensions)) continue;
      const token = segment.text;
      const bases = [...new Set(['.', docDir, appDir].filter((base) => base !== null))];
      const candidates = bases.map((base) => posix.join(base, token).replace(/\/$/, ''));
      if (candidates.some(exists)) continue;
      const allowed = allowMissing.find(
        (entry) =>
          (entry.docs === undefined || matchesAny(doc, entry.docs)) &&
          [token.replace(/\/$/, ''), ...candidates].some((candidate) =>
            matchesAny(candidate, entry.paths),
          ),
      );
      if (allowed) {
        allowed.used = true;
      } else {
        report(segment.line, `\`${token}\` does not exist`);
      }
    }
  }
  for (const [index, entry] of allowMissing.entries()) {
    if (!entry.used) {
      problems.push({
        file: 'config',
        line: 0,
        message: `allowMissing[${index}] (${entry.paths.join(', ')}) matches nothing: remove it`,
      });
    }
  }
  return problems;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const configIndex = argv.indexOf('--config');
  const configPath =
    configIndex >= 0 ? argv[configIndex + 1] : path.join(import.meta.dirname, 'check-docs.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  runChecker({
    name: 'check-docs',
    passed: 'living docs match the repository and their budgets',
    check: ({tracked, read}) => checkDocs({tracked, read, config}),
  });
}
