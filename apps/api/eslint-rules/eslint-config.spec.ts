import {spawnSync} from 'node:child_process';
import path from 'node:path';

const API = path.join(__dirname, '..');

function lint(filename: string, code: string): Array<{ruleId: string; line: number; message: string}> {
	const {stdout} = spawnSync(
		process.execPath,
		['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', filename, '-f', 'json'],
		// typescript-eslint: a single run parses the file on disk, not the given text.
		{cwd: API, input: code, encoding: 'utf8', env: {...process.env, TSESTREE_SINGLE_RUN: 'false'}},
	);
	const [{messages}] = JSON.parse(stdout) as [{messages: Array<{ruleId: string; line: number; message: string}>}];
	return messages;
}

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

	const messages = lint('test/e2e/health/health.e2e.spec.ts', spec);

	expect(messages.map(({ruleId}) => ruleId).sort()).toEqual([
		'jest/no-focused-tests',
		'jest/no-restricted-jest-methods',
		'max-lines',
		'no-restricted-imports',
		'wisp/spy-seams',
		'wisp/test-titles',
	]);
}, 60_000);

it('refuses a file parser that imports from a later folder and allows an earlier one', () => {
	const parser = `import {csvLayoutColumnCount} from '../tables/csv-layout';
import {checkedDate} from '../values/dates';

export const used = [csvLayoutColumnCount, checkedDate];
`;

	const messages = lint('src/app/modules/file-import/parsers/containers/xlsx.ts', parser);

	expect(messages).toEqual([
		expect.objectContaining({
			ruleId: 'no-restricted-imports',
			line: 1,
			message: expect.stringContaining('belongs in `containers/` or a folder before it'),
		}),
	]);
}, 60_000);
