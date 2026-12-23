import tseslint from '@typescript-eslint/eslint-plugin';

import copy from '../../.github/scripts/copy-lint.mjs';

export default [
	...tseslint.configs['flat/recommended-type-checked'],
	{
		files: ['src/**/*.ts'],
		languageOptions: {
			parserOptions: {
				project: './tsconfig.json',
				tsconfigRootDir: import.meta.dirname,
			},
		},
		plugins: {copy},
		rules: {
			'@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_', ignoreRestSiblings: true}],
			'copy/text': 'error',
			'no-nested-ternary': 'error',
		},
	},
];
