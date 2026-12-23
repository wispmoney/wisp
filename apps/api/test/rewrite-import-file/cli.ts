import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {extname, join} from 'node:path';

import {parseFile} from '@modules/file-import/parsers/parse-file';

import {EXPECTED, REWRITE, SOURCE, sourceRecord} from '../utils/import-files';
import {OwnStatement, isRewritable, rewriteImportFile} from './rewrite-import-file';
import {rewriteRules} from './rules';

const [original, folder] = process.argv.slice(2);
if (!original || !folder) throw new Error('Usage: npm run import-file:rewrite -- <original> <case folder>');

const readJson = (name: string): unknown => JSON.parse(readFileSync(join(folder, name), 'utf8'));
const source = sourceRecord.parse(readJson(SOURCE));
if (!source.bank || !isRewritable(source.format)) throw new Error('source.json needs a bank and a format of READERS');
const originalBytes = readFileSync(original);
if (createHash('sha256').update(originalBytes).digest('hex') !== source.originalSha256)
	throw new Error('source.json names another original: its originalSha256 is not that of this file');

const {bytes, statements} = rewriteImportFile(originalBytes, source.format, rewriteRules.parse(readJson(REWRITE)));
const wisp = parseFile(bytes);
if (wisp.statements.length !== statements.length) throw new Error(`Wisp reads ${wisp.statements.length} statements`);

const expected = {
	format: wisp.statements[0].format,
	statements: statements.map((own, index) => {
		const {format: _format, layout, bank, servicerBic, rows, ...statement} = wisp.statements[index];
		reportDifferences(`Statement ${index + 1}`, own, statement);
		if (rows.length !== own.rows.length)
			throw new Error(`Wisp reads ${rows.length} rows in statement ${index + 1}`);
		return {
			...(layout && {layout}),
			...(bank && {bank}),
			...(servicerBic && {servicerBic}),
			...statement,
			...own,
			rows: own.rows.map((row, rowIndex) => {
				reportDifferences(`Statement ${index + 1}, row ${rowIndex + 1}`, row, rows[rowIndex]);
				return {...rows[rowIndex], ...row};
			}),
		};
	}),
};
writeFileSync(join(folder, `${source.bank}-rewritten${extname(original).toLowerCase()}`), bytes);
writeFileSync(join(folder, EXPECTED), `${JSON.stringify(expected, null, '\t')}\n`);

type Compared = Partial<OwnStatement> | OwnStatement['rows'][number];

function reportDifferences(place: string, own: Compared, read: Compared): void {
	for (const [field, value] of Object.entries(own)) {
		const wispValue = JSON.stringify(read[field as keyof Compared]);
		if (field !== 'rows' && JSON.stringify(value) !== wispValue)
			console.warn(`${place}: ${field} is ${JSON.stringify(value)}, and Wisp reads ${wispValue}`);
	}
}
