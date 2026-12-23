import {readFileSync} from 'node:fs';

import {copiedValues} from './copied-values';

const [original, file] = process.argv.slice(2);
if (!original || !file) throw new Error('Usage: npm run import-file:check-copied -- <original> <new file>');

const {values, words} = copiedValues(readFileSync(original), readFileSync(file));
if (words.length > 0) console.log(`Words of the original, to read in the new file:\n${words.join('\n')}`);
if (values.length > 0) console.error(`The new file holds values of the original:\n${values.join('\n')}`);
else console.log('No account number, amount or longer number of the original.');
process.exitCode = values.length > 0 ? 1 : 0;
