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
const ROW_RULE_EXCEPTIONS = {
	'the financial event types': [`${BANKING}/bank-transaction-financial-event.ts`],
	'the exchange writer': [`${BANKING}/currency-exchange/currency-exchange-recompute.ts`],
	'the hide write': [`${BANKING}/services/bank-account-settings.service.ts`],
};
const ACCOUNT_BANK_EXCEPTIONS = {
	'provider calls': [
		`${BANKING}/alerts/bank-connection-alert.service.ts`,
		`${BANKING}/services/bank-authorization.service.ts`,
		`${BANKING}/services/banking-authorization-state.service.ts`,
		`${BANKING}/services/banking-sync.service.ts`,
	],
	"a bank's own transaction codes": [`${BANKING}/bank-transaction-type.ts`],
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
	'layouts, bank requests and synced accounts in file import': [
		`${FILE_IMPORT}/api/create-bank-request.dto.ts`,
		`${FILE_IMPORT}/bank-coverage-digest.service.ts`,
		`${FILE_IMPORT}/bank-import-layout.service.ts`,
		`${FILE_IMPORT}/bank-import.service.ts`,
	],
	'operator names': ['src/app/modules/operator/operator-panels.service.ts'],
};
const MODULES = 'src/app/modules';
const SERVICES = `${BANKING}/services`;
const RAW_SQL_FILES = {
	'moves in WISP-499': [
		`${MODULES}/account/account-counts.ts`,
		`${MODULES}/account/account.service.ts`,
		`${MODULES}/account/inactive-account.service.ts`,
		`${MODULES}/auth/sign-up/sign-up-limits.service.ts`,
		`${BANKING}/categorization/limits/ai-limits.service.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${BANKING}/recurring/recurring-series-hides.ts`,
		`${BANKING}/recurring/recurring-series.service.ts`,
		`${MODULES}/data-export/data-export-contents.ts`,
		`${MODULES}/import-reminders/import-reminder.service.ts`,
		`${MODULES}/operator/operator-panels.service.ts`,
	],
	'moves in WISP-500': [
		`${BANKING}/converted-amounts.ts`,
		`${BANKING}/corrections/correction-records.ts`,
		`${BANKING}/corrections/correction-undo.service.ts`,
		`${BANKING}/currency-exchange/currency-exchange-recompute.ts`,
		`${BANKING}/join-undo/bank-account-join-undo.service.ts`,
		`${BANKING}/own-transfer/own-transfer-category.ts`,
		`${BANKING}/own-transfer/own-transfer-recompute.ts`,
		`${BANKING}/reporting-currency.ts`,
		`${BANKING}/tags/tag.service.ts`,
	],
	'moves in WISP-501': [
		`${FILE_IMPORT}/bank-coverage-digest.service.ts`,
		`${FILE_IMPORT}/bank-import.service.ts`,
		`${FILE_IMPORT}/imported-row-records.service.ts`,
	],
	'moves in WISP-502': [
		`${SERVICES}/account-history-writer.service.ts`,
		`${SERVICES}/bank-account-join.service.ts`,
		`${SERVICES}/bank-account-settings.service.ts`,
		`${SERVICES}/bank-authorization.service.ts`,
		`${SERVICES}/bank-transaction-amount-conversion.service.ts`,
		`${SERVICES}/bank-transaction-persistence.service.ts`,
		`${SERVICES}/bank-transaction.service.ts`,
		`${SERVICES}/bulk-category.service.ts`,
		`${SERVICES}/data-coverage.service.ts`,
		`${SERVICES}/derived-data-refresh.service.ts`,
		`${SERVICES}/file-account-balance.service.ts`,
		`${SERVICES}/merchant-spending.service.ts`,
		`${SERVICES}/own-transfer.service.ts`,
		`${SERVICES}/report-scope.service.ts`,
		`${SERVICES}/reporting-currency.service.ts`,
	],
	'a Postgres feature': [
		`${MODULES}/account/account-deletion.service.ts`,
		`${BANKING}/categorization/limits/brave-search-budget.service.ts`,
		`${BANKING}/join-undo/restore-rows.ts`,
		`${SERVICES}/bank-connection-query.service.ts`,
		`${SERVICES}/bank-connection-removal.service.ts`,
		`${SERVICES}/bank-transaction-summary.service.ts`,
		`${SERVICES}/file-connection.ts`,
		`${SERVICES}/fx-rate.service.ts`,
		`${FILE_IMPORT}/daily-limit.ts`,
		`${MODULES}/operator/operator-stats.service.ts`,
		`${MODULES}/web-vitals/web-vitals.service.ts`,
	],
};
const HTTP_EXCEPTION_FILES = {
	'moves in WISP-508': [
		'src/app/core/personal-access-token/personal-access-token.service.ts',
		'src/app/core/rate-limit/sliding-window-limiter.ts',
		'src/app/core/session/session.service.ts',
		`${MODULES}/account/account.service.ts`,
		`${MODULES}/account/two-factor.service.ts`,
		`${MODULES}/auth/services/auth.service.ts`,
		`${MODULES}/auth/services/email-verifier.service.ts`,
		`${MODULES}/auth/services/session.serializer.ts`,
		`${MODULES}/auth/strategies/local.strategy.ts`,
		`${BANKING}/bank-logos/bank-logo.service.ts`,
		`${BANKING}/categorization/limits/ai-limits.service.ts`,
		`${BANKING}/corrections/correction-undo.service.ts`,
		`${BANKING}/errors/account-history-write-busy.error.ts`,
		`${BANKING}/errors/banking-sync-cooldown.error.ts`,
		`${BANKING}/errors/banking-sync-ownership-lost.error.ts`,
		`${BANKING}/join-undo/bank-account-join-undo.service.ts`,
		`${BANKING}/merchant-logos/merchant-logo-mask.service.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${BANKING}/recurring/recurring-changes.service.ts`,
		`${BANKING}/recurring/recurring-series.service.ts`,
		`${SERVICES}/account-history-writer.service.ts`,
		`${SERVICES}/aspsp-catalog.service.ts`,
		`${SERVICES}/bank-account-join.service.ts`,
		`${SERVICES}/bank-account-settings.service.ts`,
		`${SERVICES}/bank-authorization.service.ts`,
		`${SERVICES}/bank-connection-removal.service.ts`,
		`${SERVICES}/bank-connection.utils.ts`,
		`${SERVICES}/banking-connection-lock.service.ts`,
		`${SERVICES}/banking-sync.service.ts`,
		`${SERVICES}/bank-sync-capability.service.ts`,
		`${SERVICES}/bank-transaction-history.service.ts`,
		`${SERVICES}/bank-transaction.service.ts`,
		`${SERVICES}/bank-transaction-summary.service.ts`,
		`${SERVICES}/bulk-selection.ts`,
		`${SERVICES}/file-account-balance.service.ts`,
		`${SERVICES}/find-owned-connection.ts`,
		`${SERVICES}/merchant-spending.service.ts`,
		`${SERVICES}/one-off-purchase.service.ts`,
		`${SERVICES}/reporting-currency.service.ts`,
		`${SERVICES}/report-scope.service.ts`,
		`${BANKING}/tags/tag.service.ts`,
		`${MODULES}/data-export/data-export.service.ts`,
		`${FILE_IMPORT}/api/bank-import-upload.interceptor.ts`,
		`${FILE_IMPORT}/bank-import-layout.service.ts`,
		`${FILE_IMPORT}/bank-import.service.ts`,
		`${FILE_IMPORT}/bank-request.service.ts`,
		`${FILE_IMPORT}/imported-row-records.service.ts`,
		`${FILE_IMPORT}/layout-correction.ts`,
		`${MODULES}/import-reminders/import-reminder.service.ts`,
		`${MODULES}/test-data/test-data.service.ts`,
	],
};
const OWNER_JOIN_EXCEPTIONS = {
	'moves in WISP-499': [
		`${MODULES}/account/account.service.ts`,
		`${BANKING}/categorization/limits/ai-limits.service.ts`,
		`${BANKING}/merchant-logos/merchant-logo.service.ts`,
		`${MODULES}/data-export/data-export-contents.ts`,
		`${MODULES}/import-reminders/import-reminder.service.ts`,
	],
	'moves in WISP-500': [
		`${BANKING}/converted-amounts.ts`,
		`${BANKING}/corrections/correction-records.ts`,
		`${BANKING}/corrections/correction-undo.service.ts`,
		`${BANKING}/currency-exchange/currency-exchange-recompute.ts`,
		`${BANKING}/join-undo/bank-account-join-undo.service.ts`,
		`${BANKING}/own-transfer/own-transfer-recompute.ts`,
		`${BANKING}/tags/tag.service.ts`,
	],
	'moves in WISP-501': [`${FILE_IMPORT}/bank-import.service.ts`, `${FILE_IMPORT}/imported-row-records.service.ts`],
	'moves in WISP-502': [
		`${BANKING}/categorization/categorization-context-loader.service.ts`,
		`${BANKING}/categorization/categorization-scheduler.service.ts`,
		`${BANKING}/categorization/category-fields.ts`,
		`${BANKING}/export/transactions-csv.ts`,
		`${BANKING}/recurring/recurring-series-hides.ts`,
		`${BANKING}/recurring/recurring-series.service.ts`,
		`${SERVICES}/account-history-writer.service.ts`,
		`${SERVICES}/bank-account-join.service.ts`,
		`${SERVICES}/bank-account-settings.service.ts`,
		`${SERVICES}/bank-authorization.service.ts`,
		`${SERVICES}/bank-connection-query.service.ts`,
		`${SERVICES}/bank-connection-removal.service.ts`,
		`${SERVICES}/bank-transaction-amount-conversion.service.ts`,
		`${SERVICES}/bank-transaction-persistence.service.ts`,
		`${SERVICES}/bank-transaction-summary.service.ts`,
		`${SERVICES}/bank-transaction.service.ts`,
		`${SERVICES}/bulk-category.service.ts`,
		`${SERVICES}/bulk-selection.ts`,
		`${SERVICES}/data-coverage.service.ts`,
		`${SERVICES}/report-scope.service.ts`,
		`${SERVICES}/reporting-currency.service.ts`,
	],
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
			'**/*.controller.ts',
			'**/*.guard.ts',
			'**/*.pipe.ts',
			'src/app/core/database/migrations/**',
			...Object.values(HTTP_EXCEPTION_FILES).flat(),
		],
		rules: {'wisp/http-exceptions': 'error'},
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
			`${SERVICES}/bank-transaction-filters.ts`,
			...Object.values(OWNER_JOIN_EXCEPTIONS).flat(),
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
