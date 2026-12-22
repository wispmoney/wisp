import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {buildLayout, mappingOf} from '@modules/file-import/bank-import-layout.service';
import {LayoutAnswer, layoutAnswerSchema} from '@modules/file-import/mapper/layout-mapper.contract';
import {validateCsvLayout} from '@modules/file-import/parsers/csv-layout';
import {readCsvLayout} from '@modules/file-import/parsers/csv-layout-reader';
import {sampleTable} from '@modules/file-import/parsers/table-sample';

export const fixture = (name: string) => readFileSync(join(__dirname, 'file-import', name));

export const ANSWER: LayoutAnswer = {
	bankName: null,
	dateFormat: 'DD/MM/YYYY',
	bookingDate: 0,
	valueDate: null,
	amount: {kind: 'signed', column: 3},
	decimalMark: '.',
	thousandsSeparator: null,
	currency: {code: 'GBP'},
	balance: null,
	counterpartyName: null,
	counterpartyAccount: null,
	description: [1],
	account: null,
	transactionDate: null,
	pending: null,
};

export function propose(file: string | Buffer, answer: Partial<LayoutAnswer>) {
	const bytes = typeof file === 'string' ? Buffer.from(file) : file;
	const sample = sampleTable(bytes)!;
	const built = buildLayout(layoutAnswerSchema.parse({...ANSWER, ...answer}), sample, 'EUR')!;
	const validation = validateCsvLayout(built.layout);
	if (!validation.ok) throw new Error(validation.error);
	const read = readCsvLayout(bytes, [validation.layout], {owned: true, today: '2026-11-15'});
	return {
		layout: validation.layout,
		mapping: mappingOf(validation.layout, sample.header),
		statements: read?.statements.map(({accountIban, bank, rows}) => ({
			accountIban,
			bank,
			rows: rows.map(({amount, counterpartyIban}) => [amount, counterpartyIban]),
		})),
		rows: read?.statements.flatMap(({rows}) => rows),
	};
}

export const lines = (...rows: string[]) => [...rows, ''].join('\n');

export const rowsOf = (proposed: ReturnType<typeof propose>) =>
	proposed.rows?.map(({bookingDate, amount, description}) => [bookingDate, amount, description]);
export const ROWS = (descriptions: string[], amounts = ['-12.50', '2500.00', '-62.10']) =>
	['2026-10-02', '2026-10-05', '2026-10-09'].map((date, index) => [date, amounts[index], descriptions[index]]);
