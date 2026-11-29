const tseslint = require('@typescript-eslint/eslint-plugin');
const tsParser = require('@typescript-eslint/parser');
const prettierConfig = require('eslint-config-prettier/flat');

const wisp = require('./eslint-rules/wisp');

const bankingImportMessage = 'Banking never imports from file import; file import maps its rows to banking types.';
const FILE_IMPORT_TABLES = '\\bbank_import';
const RECURRING_TABLES = '\\brecurring_(series_hides|snapshots|continuation_unlinks)\\b';

/** Refuses string and template literals that name another module's tables. */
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
		files: ['src/**/*.ts', 'test/**/*.ts'],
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
		},
	},
	{
		// Tests stay at the non-type-checked level: supertest bodies, jest mocks and their casts are untyped,
		// so these rules flag almost every assertion and mock without finding real bugs.
		files: ['test/**/*.ts', 'src/**/*.spec.ts'],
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
		// File import depends on banking, never the reverse: banking reaches import records, doubtful rows and
		// recurring hides through the modules that own them (`ImportedRowRecords`, `recurring/`).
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
		files: ['src/**/*.ts', 'test/**/*.ts'],
		plugins: {wisp},
		rules: {
			'wisp/disable-reason': 'error',
			'wisp/forward-ref': 'error',
		},
	},
	{
		// Migrations compile against live banking code on purpose (docs/migrations-and-image.md). The file parsers run
		// in the parse child, which a source checkout starts through ts-node without the path aliases.
		files: ['src/**/*.ts'],
		ignores: ['src/app/core/database/migrations/**', 'src/app/modules/file-import/parsers/**'],
		rules: {'wisp/module-boundaries': 'error'},
	},
	{
		files: ['src/**/*.service.ts'],
		rules: {'wisp/service-errors': 'error'},
	},
	{
		files: ['src/**/*.spec.ts', 'test/**/*.ts'],
		rules: {
			'wisp/positional-doubles': 'error',
			'wisp/test-titles': 'error',
		},
	},
	{
		files: ['src/**/*.ts'],
		ignores: ['src/**/*.spec.ts', 'src/app/core/database/migrations/**'],
		rules: {'wisp/pending-status': 'error'},
	},
	{
		// Each field group has one writing module; migrations, seed data and test fixtures write them directly.
		files: ['src/**/*.ts'],
		ignores: [
			'src/**/*.spec.ts',
			'src/app/core/database/migrations/**',
			'src/app/modules/banking/categorization/category-fields.ts',
		],
		rules: {'wisp/category-fields': 'error'},
	},
	{
		files: ['src/**/*.ts'],
		ignores: [
			'src/**/*.spec.ts',
			'src/app/core/database/migrations/**',
			'src/app/modules/banking/services/reporting-currency.service.ts',
		],
		rules: {'wisp/base-currency': 'error'},
	},
	{
		files: ['src/**/*.ts'],
		ignores: [
			'src/**/*.spec.ts',
			'src/app/core/database/migrations/**',
			'src/app/modules/banking/converted-amounts.ts',
		],
		rules: {'wisp/converted-amounts': 'error'},
	},
	{
		// Migrations compute identity keys with the frozen copy in `migration-support/`, so a later change to the live
		// module cannot change keys a shipped migration wrote.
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
