import {spawnSync} from 'node:child_process';
import path from 'node:path';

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
