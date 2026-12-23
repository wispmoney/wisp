import {readFileSync} from 'node:fs';

import {copiedValues} from './copied-values';

const [original, file] = process.argv.slice(2);
if (!original || !file) throw new Error('Usage: npm run import-file:check-copied -- <original> <new file>');

const {values, toRead} = copiedValues(readFileSync(original), readFileSync(file));
if (toRead.length > 0) console.log(`Also in the original, to read in the new file:\n${toRead.join('\n')}`);
if (values.length > 0) console.error(`Values of the original:\n${values.join('\n')}`);
else console.log('No value that is certainly of the original.');
process.exitCode = values.length > 0 ? 1 : 0;
