import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const LIST = 'eslint-rules/test-exemptions.json';
const base = process.argv[2] ?? 'origin/main';

const git = (...args) => spawnSync('git', args, {encoding: 'utf8'});

if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`).status !== 0) {
  console.error(`Can't compare the test lint exemptions: ${base} is not a commit here.`);
  process.exit(2);
}

const entries = (list) =>
  Object.entries(JSON.parse(list)).flatMap(([file, rules]) =>
    rules.map((rule) => `${file}: ${rule}`),
  );

const before = git('show', `${base}:./${LIST}`);
const kept = new Set(before.status === 0 ? entries(before.stdout) : []);
const added = entries(readFileSync(LIST, 'utf8')).filter((entry) => !kept.has(entry));

if (before.status === 0 && added.length > 0) {
  console.error(
    `${LIST} only shrinks. Make these files follow the rule instead of exempting them:\n${added.join('\n')}`,
  );
  process.exit(1);
}
