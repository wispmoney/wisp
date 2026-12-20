import {defineConfig} from 'vitest/config';

import {SOURCE_ALIASES} from './config/source-aliases.ts';

export default defineConfig({
  resolve: {alias: SOURCE_ALIASES},
  test: {include: ['test/unit/**/*.spec.ts']},
});
