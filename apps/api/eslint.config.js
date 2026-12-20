const tseslint = require('@typescript-eslint/eslint-plugin');
const tsParser = require('@typescript-eslint/parser');
const prettierConfig = require('eslint-config-prettier/flat');
const copy = require('../../.github/scripts/copy-lint.mjs').default;

const wisp = require('./eslint-rules/wisp');

const bankingImportMessage = 'Banking never imports from file import; file import maps its rows to banking types.';
const FILE_IMPORT_TABLES = '\\bbank_import';
const RECURRING_TABLES = '\\brecurring_(series_hides|snapshots|continuation_unlinks)\\b';

const BANKING = 'src/app/modules/banking';
const FILE_IMPORT = 'src/app/modules/file-import';
const DATA_EXPORT = 'src/app/modules/data-export/data-export-contents.ts';
const ROW_RULE_EXCEPTIONS = {
	'the financial event types': [`${BANKING}/bank-transaction-financial-event.ts`],
	'the exchange writer': [`${BANKING}/currency-exchange/currency-exchange-recompute.ts`],
	'the hide write': [`${BANKING}/services/bank-account-settings.service.ts`],
	'the data export columns': [DATA_EXPORT],
};
const ACCOUNT_BANK_EXCEPTIONS = {
	'provider calls': [
		`${BANKING}/alerts/bank-connection-alert.service.ts`,
		`${BANKING}/services/bank-authorization.service.ts`,
		`${BANKING}/services/banking-authorization-state.service.ts`,
		`${BANKING}/services/banking-sync.service.ts`,
	],
	'a connection and its logo': [`${BANKING}/services/bank-connection-query.service.ts`],
	'stored names and identities': [
		`${BANKING}/services/bank-account-join.service.ts`,
		`${BANKING}/services/bank-connection-removal.service.ts`,
	],
	'the categorizer': [
		`${BANKING}/categorization/bank-transaction-categorization-input.ts`,
		`${BANKING}/categorization/categorization-pipeline.service.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${BANKING}/services/account-history-writer.service.ts`,
	],
	'CSV and sort': [`${BANKING}/export/transactions-csv.ts`, `${BANKING}/services/bank-transaction.service.ts`],
	"accountBank's input in the data export": [DATA_EXPORT],
	'layouts, bank requests and synced accounts in file import': [
		`${FILE_IMPORT}/api/create-bank-request.dto.ts`,
		`${FILE_IMPORT}/bank-coverage-digest.service.ts`,
		`${FILE_IMPORT}/bank-import-layout.service.ts`,
		`${FILE_IMPORT}/bank-import.service.ts`,
	],
	'operator names': ['src/app/modules/operator/operator-panels.service.ts'],
};

function namesTables(pattern, owner) {
	const message = `Only ${owner} names its tables; call the module that owns them.`;
	return [
		{selector: `Literal[value=/${pattern}/]`, message},
		{selector: `TemplateElement[value.raw=/${pattern}/]`, message},
	];
}

module.exports = [
	{
		ignores: ['dist/**', 'coverage/**', 'node_modules/**'],
	},
	{
		linterOptions: {reportUnusedDisableDirectives: 'error'},
	},
	...tseslint.configs['flat/recommended-type-checked'],
	{
		files: ['src/**/*.ts', 'test/**/*.ts', 'eslint-rules/**/*.ts'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				project: './tsconfig.json',
				tsconfigRootDir: __dirname,
				sourceType: 'module',
			},
		},
		rules: {
			'@typescript-eslint/explicit-function-return-type': 'off',
			'@typescript-eslint/explicit-module-boundary-types': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_', ignoreRestSiblings: true}],
			'no-console': 'off',
			'no-nested-ternary': 'error',
		},
	},
	{
		// supertest: response bodies are untyped, as are Jest mocks and their casts.
		files: ['test/**/*.ts', 'src/**/*.spec.ts', 'eslint-rules/**/*.spec.ts'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/unbound-method': 'off',
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/no-unnecessary-type-assertion': 'off',
			'@typescript-eslint/no-base-to-string': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'@typescript-eslint/no-duplicate-type-constituents': 'off',
		},
	},
	{
		files: ['src/app/modules/banking/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{patterns: [{group: ['@modules/file-import/*', '**/file-import/*'], message: bankingImportMessage}]},
			],
			'no-restricted-syntax': ['error', ...namesTables(FILE_IMPORT_TABLES, 'file import')],
		},
	},
	{
		files: ['src/app/modules/banking/**/*.ts'],
		ignores: ['src/app/modules/banking/recurring/**'],
		rules: {
			'no-restricted-syntax': [
				'error',
				...namesTables(FILE_IMPORT_TABLES, 'file import'),
				...namesTables(RECURRING_TABLES, 'recurring'),
			],
		},
	},
	{
		files: [
			'src/app/**/*messages.constants.ts',
			'src/app/modules/banking/alerts/**/*.ts',
			'src/app/modules/banking/mcp/**/*.ts',
			'src/app/modules/file-import/bank-import-refusal.exception.ts',
			'src/app/modules/file-import/api/bank-import-upload-queue.ts',
			'src/app/modules/file-import/api/bank-import.controller.ts',
			'src/app/modules/file-import/bank-import.service.ts',
			'src/app/modules/file-import/bank-import-layout.service.ts',
			'src/app/modules/file-import/bank-request.service.ts',
			'src/app/modules/account/account-deletion.service.ts',
			'src/app/modules/data-export/data-export.service.ts',
			'src/app/modules/import-reminders/import-reminder.service.ts',
			'src/app/modules/operator/operator.guard.ts',
			'src/app/core/email/**/*.ts',
		],
		ignores: ['**/*.spec.ts'],
		plugins: {copy},
		rules: {'copy/text': 'error'},
	},
	{
		files: ['src/**/*.ts', 'test/**/*.ts', 'eslint-rules/**/*.ts'],
		plugins: {wisp},
		rules: {
			'wisp/disable-reason': 'error',
			'wisp/forward-ref': 'error',
		},
	},
	{
		// apps/api/docs/migrations-and-image.md, "Migrations": migrations import live banking code.
		files: ['src/**/*.ts'],
		ignores: ['src/app/core/database/migrations/**'],
		rules: {'wisp/module-boundaries': 'error'},
	},
	{
		// ts-node: starts the file parsers' parse child in a source checkout without the path aliases.
		files: ['src/app/modules/file-import/parsers/**/*.ts'],
		rules: {
			'wisp/module-boundaries': [
				'error',
				{
					allow: [
						'src/app/modules/banking/own-transfer/iban',
						'src/app/modules/banking/export/wisp-export-header',
					],
				},
			],
		},
	},
	{
		files: ['src/**/*.service.ts'],
		rules: {'wisp/service-errors': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: [
			'**/*.spec.ts',
			'src/app/core/database/migrations/**',
			`${BANKING}/bank-transaction-row-rules.ts`,
			...Object.values(ROW_RULE_EXCEPTIONS).flat(),
		],
		rules: {'wisp/row-rules': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: [
			'**/*.spec.ts',
			'src/app/core/database/migrations/**',
			`${BANKING}/bank-identity.ts`,
			...Object.values(ACCOUNT_BANK_EXCEPTIONS).flat(),
		],
		rules: {'wisp/account-bank': 'error'},
	},
	{
		files: ['src/**/*.spec.ts', 'test/**/*.ts', 'eslint-rules/**/*.spec.ts'],
		rules: {
			'wisp/positional-doubles': 'error',
			'wisp/test-titles': 'error',
		},
	},
	{
		files: ['src/app/core/database/migrations/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['**/bank-transaction-identity', '@modules/banking/bank-transaction-identity'],
							message: 'Migrations use the frozen `migration-support/bank-transaction-identity-v2.ts`.',
						},
					],
				},
			],
		},
	},
	prettierConfig,
];
