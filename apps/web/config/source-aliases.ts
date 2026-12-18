import path from 'node:path';

export const SOURCE_ALIASES = {
  '@': path.resolve(import.meta.dirname, '../src'),
  '@wisp/contracts': path.resolve(import.meta.dirname, '../../../packages/contracts/src'),
};
