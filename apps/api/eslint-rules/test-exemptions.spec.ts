import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const SCRIPT = path.join(__dirname, '..', 'scripts', 'check-test-exemptions.mjs');
const LIST = 'eslint-rules/test-exemptions.json';
const SPEC = 'test/e2e/example.e2e.spec.ts';
const MOVED_SPEC = 'test/e2e/example/example.e2e.spec.ts';

let repo: string;

const git = (...args: string[]) =>
	execFileSync('git', ['-c', 'user.name=Example', '-c', 'user.email=user@example.com', ...args], {cwd: repo});

function commit(list: Record<string, string[]> | null) {
	if (list) writeFileSync(path.join(repo, LIST), JSON.stringify(list));
	git('add', '-A');
	git('commit', '--allow-empty', '--no-verify', '-qm', 'Example');
}

function check() {
	const {status, stderr} = spawnSync(process.execPath, [SCRIPT], {cwd: repo, encoding: 'utf8'});
	return {status, stderr};
}

beforeEach(() => {
	repo = mkdtempSync(path.join(tmpdir(), 'test-exemptions-'));
	mkdirSync(path.join(repo, 'eslint-rules'));
	mkdirSync(path.dirname(path.join(repo, MOVED_SPEC)), {recursive: true});
	writeFileSync(path.join(repo, SPEC), "it('reads an example', () => {});\n");
	git('init', '-q');
});

afterEach(() => rmSync(repo, {recursive: true, force: true}));

const API = path.join(__dirname, '..');

it('lints a new E2E spec for spies, seeded accounts, focused tests, retries, change titles and length', () => {
	const spec = `import {VERIFIED_ACCOUNT_EMAIL} from '../../../scripts/seed-data/seed.constants';
import {AccountService} from '../../../src/app/modules/account/account.service';
import {getApp} from '../../setup/e2e.setup';

jest.retryTimes(2);
it.only('no longer signs in', () => {
	jest.spyOn(getApp().get(AccountService), 'findByEmail');
	expect(VERIFIED_ACCOUNT_EMAIL).toBeDefined();
});
${'\n'.repeat(800)}`;

	const {stdout} = spawnSync(
		process.execPath,
		[
			'node_modules/eslint/bin/eslint.js',
			'--stdin',
			'--stdin-filename',
			'test/e2e/health/health.e2e.spec.ts',
			'-f',
			'json',
		],
		// typescript-eslint: a single run parses the file on disk, not the given text.
		{cwd: API, input: spec, encoding: 'utf8', env: {...process.env, TSESTREE_SINGLE_RUN: 'false'}},
	);

	const [{messages}] = JSON.parse(stdout) as [{messages: Array<{ruleId: string}>}];
	expect(messages.map(({ruleId}) => ruleId).sort()).toEqual([
		'jest/no-focused-tests',
		'jest/no-restricted-jest-methods',
		'max-lines',
		'no-restricted-imports',
		'wisp/spy-seams',
		'wisp/test-titles',
	]);
}, 60_000);

describe('the test exemption check', () => {
	it.each([
		['a new file', {[SPEC]: ['max-lines'], 'src/new.spec.ts': ['max-lines']}, 'src/new.spec.ts: max-lines'],
		['a new rule for a listed file', {[SPEC]: ['max-lines', 'wisp/spy-seams']}, `${SPEC}: wisp/spy-seams`],
	])('refuses %s and names the entry', (_case, list, entry) => {
		commit({[SPEC]: ['max-lines']});
		commit(list);

		const {status, stderr} = check();

		expect(status).toBe(1);
		expect(stderr).toContain(entry);
	});

	it.each([
		['a list that lost an entry', {[SPEC]: ['max-lines', 'wisp/spy-seams']}, {[SPEC]: ['max-lines']}],
		['an unchanged list', {[SPEC]: ['max-lines']}, {[SPEC]: ['max-lines']}],
		['the first list', null, {[SPEC]: ['max-lines']}],
	])('passes %s', (_case, before, after) => {
		commit(before);
		commit(after);

		expect(check()).toEqual({status: 0, stderr: ''});
	});

	it('passes an entry that follows its moved file, and refuses a new rule for it', () => {
		commit({[SPEC]: ['max-lines']});
		renameSync(path.join(repo, SPEC), path.join(repo, MOVED_SPEC));
		commit({[MOVED_SPEC]: ['max-lines']});
		expect(check()).toEqual({status: 0, stderr: ''});

		git('reset', '-q', '--soft', 'HEAD^1');
		commit({[MOVED_SPEC]: ['max-lines', 'wisp/spy-seams']});
		expect(check()).toMatchObject({
			status: 1,
			stderr: expect.stringContaining(`${MOVED_SPEC}: wisp/spy-seams`),
		});
	});

	it('refuses to run without the base commit', () => {
		commit({[SPEC]: ['max-lines']});

		expect(check()).toMatchObject({status: 1, stderr: expect.stringContaining('fetch-depth')});
	});
});
