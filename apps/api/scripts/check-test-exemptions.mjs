import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const LIST = 'eslint-rules/test-exemptions.json';
const BASE = 'HEAD^1';

const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});

function succeeds(...args) {
	try {
		git(...args);
		return true;
	} catch {
		return false;
	}
}

function fail(message) {
	console.error(message);
	process.exit(1);
}

if (!succeeds('rev-parse', '--verify', BASE)) fail(`${BASE} is missing; check out with fetch-depth 2.`);

if (succeeds('cat-file', '-e', `${BASE}:./${LIST}`)) {
	const base = JSON.parse(git('show', `${BASE}:./${LIST}`));
	const current = JSON.parse(readFileSync(LIST, 'utf8'));
	const renames = git('diff', '--relative', '-M', '--diff-filter=R', '--name-status', BASE, 'HEAD');
	const movedFrom = new Map(
		renames
			.split('\n')
			.filter(Boolean)
			.map((line) => line.split('\t'))
			.map(([, from, to]) => [to, from]),
	);
	const added = Object.entries(current).flatMap(([file, rules]) => {
		const allowed = [...(base[file] ?? []), ...(base[movedFrom.get(file)] ?? [])];
		return rules.filter((rule) => !allowed.includes(rule)).map((rule) => `${file}: ${rule}`);
	});
	if (added.length)
		fail(
			`${LIST} only loses entries. Fix the test so it needs no exemption:\n${added.map((entry) => `  ${entry}`).join('\n')}`,
		);
}
