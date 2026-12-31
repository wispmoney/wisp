const tseslint = require('@typescript-eslint/eslint-plugin');
const tsParser = require('@typescript-eslint/parser');
const prettierConfig = require('eslint-config-prettier/flat');
const jest = require('eslint-plugin-jest');
const copy = require('../../.github/scripts/copy-lint.mjs').default;

const wisp = require('./eslint-rules/wisp');

const bankingImportMessage = 'Banking never imports from file import; file import maps its rows to banking types.';
const FILE_IMPORT_TABLES = '\\bbank_import';
const RECURRING_TABLES = '\\brecurring_(series_hides|snapshots|continuation_unlinks)\\b';

const BANKING = 'src/app/modules/banking';
const FILE_IMPORT = 'src/app/modules/file-import';
const ROW_RULE_EXCEPTIONS = {
	'the financial event types': [`${BANKING}/bank-transaction-financial-event.ts`],
	'the exchange writer': [`${BANKING}/currency-exchange/currency-exchange-recompute.ts`],
	'the hide write': [`${BANKING}/connections/bank-account-settings.service.ts`],
};
const ACCOUNT_BANK_EXCEPTIONS = {
	'provider calls': [
		`${BANKING}/alerts/bank-connection-alert.service.ts`,
		`${BANKING}/connections/bank-authorization.service.ts`,
		`${BANKING}/connections/banking-authorization-state.service.ts`,
		`${BANKING}/sync/banking-sync.service.ts`,
	],
	"a bank's own transaction codes": [`${BANKING}/bank-transaction-type.ts`],
	'a connection and its logo': [`${BANKING}/connections/bank-connection-query.service.ts`],
	'stored names and identities': [
		`${BANKING}/connections/bank-account-join.service.ts`,
		`${BANKING}/connections/bank-connection-removal.service.ts`,
	],
	'the categorizer': [
		`${BANKING}/categorization/bank-transaction-categorization-input.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${BANKING}/transactions/account-history-writer.service.ts`,
	],
	'CSV and sort': [`${BANKING}/export/transactions-csv.ts`, `${BANKING}/transactions/bank-transaction.service.ts`],
	'layouts, bank requests and synced accounts in file import': [
		`${FILE_IMPORT}/bank-requests/bank-coverage-digest.service.ts`,
		`${FILE_IMPORT}/importing/statement-placement.service.ts`,
		`${FILE_IMPORT}/saved-layouts/bank-import-layout.service.ts`,
		`${FILE_IMPORT}/saved-layouts/bank-names.ts`,
	],
	'operator names': ['src/app/modules/operator/operator-panels.service.ts'],
};
const MODULES = 'src/app/modules';
const RAW_SQL_FILES = {
	'a Postgres feature': [
		`${MODULES}/account/account-deletion.service.ts`,
		`${MODULES}/account/inactive-account.service.ts`,
		`${MODULES}/auth/sign-up/sign-up-limits.service.ts`,
		`${BANKING}/amount-conversion/converted-amounts.ts`,
		`${BANKING}/amount-conversion/fx-rate.service.ts`,
		`${BANKING}/amount-conversion/reporting-currency.ts`,
		`${BANKING}/categorization/limits/ai-limits.service.ts`,
		`${BANKING}/categorization/limits/brave-search-budget.service.ts`,
		`${BANKING}/connections/bank-account-settings.service.ts`,
		`${BANKING}/connections/bank-authorization.service.ts`,
		`${BANKING}/connections/bank-connection-query.service.ts`,
		`${BANKING}/connections/bank-connection-removal.service.ts`,
		`${BANKING}/connections/file-connection.ts`,
		`${BANKING}/corrections/correction-records.ts`,
		`${BANKING}/corrections/correction-undo.service.ts`,
		`${BANKING}/currency-exchange/currency-exchange-recompute.ts`,
		`${BANKING}/join-undo/bank-account-join-undo.service.ts`,
		`${BANKING}/join-undo/restore-rows.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${BANKING}/own-transfer/own-transfer-recompute.ts`,
		`${BANKING}/recurring/recurring-series-decisions.ts`,
		`${BANKING}/recurring/recurring-series.service.ts`,
		`${BANKING}/reports/bank-transaction-summary.service.ts`,
		`${BANKING}/reports/report-scope.service.ts`,
		`${BANKING}/tags/tag.service.ts`,
		`${BANKING}/transactions/account-history-writer.service.ts`,
		`${BANKING}/transactions/bank-transaction-persistence.service.ts`,
		`${FILE_IMPORT}/daily-limit.ts`,
		`${FILE_IMPORT}/importing/doubtful-candidates.ts`,
		`${FILE_IMPORT}/importing/import-summary.ts`,
		`${FILE_IMPORT}/importing/imported-row-records.service.ts`,
		`${MODULES}/operator/operator-stats.service.ts`,
		`${MODULES}/web-vitals/web-vitals.service.ts`,
	],
};
const SLIDING_LIMIT_FILES = {
	'the "address already has an account" notice': [`${MODULES}/auth/services/email-verifier.service.ts`],
	'tries that a correct login gives back or clears': [`${MODULES}/auth/services/log-in-tries.service.ts`],
	'emails counted only when one is about to be sent': [`${MODULES}/auth/services/email-limits.service.ts`],
	'demo starts, given back when no demo starts': [`${MODULES}/demo/demo-start-limit.service.ts`],
	'its provider': ['src/app/core/rate-limit/rate-limit.module.ts'],
};
const DEMO_GATE_EXCEPTIONS = {
	'the one Claude client, which checks the account of each call': ['src/app/core/anthropic/claude-calls.service.ts'],
	'the one mailer, which checks the account of each email': ['src/app/core/email/email-delivery.service.ts'],
	'specs, which build doubles of both': ['src/app/**/*.spec.ts'],
};
const PARSERS = `${FILE_IMPORT}/parsers`;
const LATER_PARSER_FOLDERS = {
	values: ['containers', 'banks', 'formats', 'tables'],
	containers: ['banks', 'formats', 'tables'],
	banks: ['formats', 'tables'],
	formats: ['tables'],
	tables: ['formats'],
};
const SPECS = ['src/**/*.spec.ts', 'test/**/*.spec.ts', 'eslint-rules/**/*.spec.ts'];
const SPY_SEAMS = {
	'outside providers': [
		'EnableBankingClient',
		'ClaudeBankTransactionCategorizationProvider',
		'LayoutMapper',
		'Messages',
		'BraveWebSearchClient',
		'LogoDevClient',
		'MerchantSiteFetcher',
		'WebPushSender',
		'MailerService',
		'globalThis.fetch',
	],
	clocks: ['Clock', 'DateConstructor'],
	'database and Redis faults': [
		'DataSource',
		'EntityManager',
		'QueryRunner',
		'Repository',
		'SelectQueryBuilder',
		'Redis',
		'EmailService.send',
		'Queue',
	],
	loggers: ['Logger'],
};
const SEEDED_ACCOUNT_SPECS = {
	'sign-in as a seeded account': [
		'test/e2e/auth/auth-guard.e2e.spec.ts',
		'test/e2e/auth/login.e2e.spec.ts',
		'test/e2e/auth/logout.e2e.spec.ts',
		'test/e2e/auth/sessions.e2e.spec.ts',
		'test/e2e/auth/signup.e2e.spec.ts',
	],
};

function namesTables(pattern, owner) {
	const message = `Only ${owner} names its tables; call the module that owns them.`;
	return [
		{selector: `Literal[value=/${pattern}/]`, message},
		{selector: `TemplateElement[value.raw=/${pattern}/]`, message},
	];
}

function parserFolder([folder, later]) {
	return {
		files: [`${PARSERS}/${folder}/**/*.ts`],
		ignores: ['**/*.spec.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							regex: `/(?:(?:${later.join('|')})/|parse-file$)`,
							message: `Code that \`${folder}/\` needs belongs in \`${folder}/\` or a folder before it, never a later one (apps/api/docs/file-import.md, "Folders").`,
						},
					],
				},
			],
		},
	};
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
			'@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_', ignoreRestSiblings: true}],
			'@typescript-eslint/switch-exhaustiveness-check': 'error',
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
		files: ['src/**/*.ts'],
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
		files: [`${PARSERS}/**/*.ts`],
		rules: {
			'wisp/module-boundaries': [
				'error',
				{
					allow: [
						'src/app/modules/banking/bank-text/addresses',
						'src/app/modules/banking/bank-text/iban',
						'src/app/modules/banking/export/wisp-export-header',
					],
				},
			],
		},
	},
	...Object.entries(LATER_PARSER_FOLDERS).map(parserFolder),
	{
		files: ['src/**/*.service.ts'],
		rules: {'wisp/service-errors': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: ['**/*.spec.ts', '**/*.controller.ts', '**/*.guard.ts', '**/*.pipe.ts'],
		rules: {'wisp/http-exceptions': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: ['**/*.spec.ts', ...Object.values(SLIDING_LIMIT_FILES).flat()],
		rules: {'wisp/request-limits': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: Object.values(DEMO_GATE_EXCEPTIONS).flat(),
		rules: {'wisp/demo-gates': 'error'},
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
		files: ['src/app/**/*.ts'],
		ignores: [
			'**/*.spec.ts',
			'src/app/core/database/migrations/**',
			'src/app/core/database/raw-query.ts',
			...Object.values(RAW_SQL_FILES).flat(),
		],
		rules: {'wisp/raw-sql': 'error'},
	},
	{
		files: ['src/app/**/*.ts'],
		ignores: [
			'**/*.spec.ts',
			'src/app/core/database/migrations/**',
			`${BANKING}/owned-rows-sql.ts`,
			`${BANKING}/transactions/bank-transaction-filters.ts`,
		],
		rules: {'wisp/owner-join': 'error'},
	},
	{
		files: ['src/**/*.spec.ts', 'test/**/*.ts', 'eslint-rules/**/*.spec.ts'],
		rules: {
			'wisp/positional-doubles': 'error',
			'wisp/test-titles': 'error',
		},
	},
	{
		...jest.configs['flat/recommended'],
		files: SPECS,
		rules: {
			...jest.configs['flat/recommended'].rules,
			'jest/expect-expect': ['error', {assertFunctionNames: ['expect*', '**.expect']}],
			'jest/no-restricted-jest-methods': ['error', {retryTimes: 'A flaky test gets a root-cause fix.'}],
			'max-lines': ['error', 800],
		},
	},
	{
		files: ['test/**/*.ts'],
		rules: {'wisp/spy-seams': ['error', {allow: Object.values(SPY_SEAMS).flat()}]},
	},
	{
		files: ['test/e2e/**/*.ts'],
		ignores: Object.values(SEEDED_ACCOUNT_SPECS).flat(),
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['**/seed-data/seed.constants'],
							message:
								'Make a fresh owner (createOwner in test/utils/owner.ts); seeded accounts are for the sign-in specs in SEEDED_ACCOUNT_SPECS (apps/api/docs/e2e-and-seeding.md, "Test lint").',
						},
					],
				},
			],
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
							group: [
								'**/bank-transaction-identity',
								'@modules/banking/transactions/bank-transaction-identity',
							],
							message: 'Migrations use the frozen `migration-support/bank-transaction-identity-v2.ts`.',
						},
					],
				},
			],
		},
	},
	prettierConfig,
];
