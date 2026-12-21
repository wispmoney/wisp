import tsParser from '@typescript-eslint/parser';

import copy from '../../.github/scripts/copy-lint.mjs';

export default [
	{
		files: ['src/**/*.ts'],
		languageOptions: {parser: tsParser},
		plugins: {copy},
		rules: {'copy/text': 'error'},
	},
];
