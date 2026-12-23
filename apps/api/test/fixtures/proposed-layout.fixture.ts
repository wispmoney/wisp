import {validateCsvLayout} from '@modules/file-import/parsers/tables/csv-layout';
import {readCsvLayout} from '@modules/file-import/parsers/tables/csv-layout-reader';
import {sampleTable} from '@modules/file-import/parsers/tables/table-sample';
import {buildLayout} from '@modules/file-import/saved-layouts/layout-from-answer';
import {mappingOf} from '@modules/file-import/saved-layouts/layout-preview';
import {LayoutAnswer, layoutAnswerSchema} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';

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
