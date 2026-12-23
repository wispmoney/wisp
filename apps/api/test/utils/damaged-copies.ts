import {isZip, readZipEntries} from '@modules/file-import/parsers/containers/zip-reader';

import {createZip} from '../fixtures/statement-file.fixture';
import {ExpectedStatement, ReadImportFile} from './import-files';

const ROWS: Partial<Record<ReadImportFile['source']['format'], RegExp>> = {
	camt053: /<Ntry>.*?<\/Ntry>/gs,
	mt940: /^:61:.*?(?=^:6[12])/gms,
	xlsx: /<row .*?<\/row>/gs,
};
const LINES = /^.+\r?\n?/gm;
const MIN_CHAINED_ROWS = 3;

export function statementShowingDamage({expected}: ReadImportFile): ExpectedStatement | null {
	return (
		expected.statements
			.filter(
				({openingBalance, closingBalance, rows}) =>
					(rows.length > 0 && openingBalance && closingBalance) ||
					(rows.length >= MIN_CHAINED_ROWS && rows.every(({balanceAfter}) => balanceAfter !== null)),
			)
			.sort((left, right) => right.rows.length - left.rows.length)[0] ?? null
	);
}

export type Damage = 'altered amount' | 'removed row' | 'cut mid-row';

export function damagedCopies(file: ReadImportFile): {damage: Damage; copy: Buffer}[] {
	const {rows} = statementShowingDamage(file)!;
	const {amount, balanceAfter} = rows[Math.floor(rows.length / 2)];
	const entries = isZip(file.bytes) ? readZipEntries(file.bytes) : [{name: '', content: file.bytes}];
	const texts = entries.map(({content}) => content.toString('latin1'));
	for (const [index, text] of texts.entries()) {
		const written = [...text.matchAll(ROWS[file.source.format] ?? LINES)].filter(([row]) => writes(row, amount));
		const row = written.find(([candidate]) => writes(candidate, balanceAfter)) ?? written[0];
		if (!row) continue;
		const [start, end] = [row.index, row.index + row[0].length];
		const digit = start + positionOf(row[0], amount);
		const damaged = (damage: Damage, edited: string) => {
			const content = Buffer.from(edited, 'latin1');
			return {
				damage,
				copy: isZip(file.bytes) ? createZip(entries.with(index, {...entries[index], content})) : content,
			};
		};
		return [
			damaged(
				'altered amount',
				`${text.slice(0, digit)}${(Number(text[digit]) + 1) % 10}${text.slice(digit + 1)}`,
			),
			damaged('removed row', text.slice(0, start) + text.slice(end)),
			damaged('cut mid-row', text.slice(0, start + Math.floor((end - start) / 2))),
		];
	}
	throw new Error(`${file.id} writes no row of ${amount}`);
}

const writes = (row: string, value: string | null) => value !== null && positionOf(row, value) >= 0;

function positionOf(row: string, value: string): number {
	const [whole, fraction = ''] = value.replace('-', '').split('.');
	const digits = [...whole].join("[., ']?");
	const decimals = fraction.replace(/0+$/, '');
	const written = decimals ? `[.,]${decimals}0*(?!\\d)` : '(?:[.,]0+(?!\\d)|(?![.,]?\\d))';
	return row.search(new RegExp(`(?<!\\d[.,]?)0*${digits}${written}`));
}
