import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {
	BALANCE,
	DEBIT_CREDIT,
	HEADERLESS,
	ROWS_OF,
	file,
	fixture,
	ownedRefusal,
	refusal,
} from '../../../../../test/fixtures/saved-csv-layouts.fixture';
import {createWorkbook, createZip} from '../../../../../test/fixtures/statement-file.fixture';
import {CsvLayout} from './csv-layout';
import {readCsvLayout} from './csv-layout-reader';
import {CSV_LAYOUTS} from './csv-layouts';
import {parseFile} from './parse-file';
import {readZipEntries} from './zip-reader';

const WORKBOOK: CsvLayout = {
	id: 'learned-workbook',
	bank: 'Example Bank',
	recognize: {header: ['Date', 'Details', 'Amount']},
	source: 'xlsx',
	skipBefore: 1,
	decimalMark: '.',
	dateFormat: 'DD/MM/YYYY',
	currency: {fixed: 'EUR'},
	bookingDate: 0,
	amount: {kind: 'signed', column: 2},
	description: [1],
};
const WORKBOOK_ROWS: Array<Array<string | number | null>> = [
	['Example statement'],
	['Date', 'Details', 'Amount'],
	[46083, 'Example Shop', -12.5],
	['04/03/2026', 'Example Employer', '2500.00'],
];
const writtenWorkbook = (rows: Array<Array<string | number | null>>, written: Record<string, string>) =>
	createZip(
		readZipEntries(createWorkbook(rows)).map(({name, content}) => ({
			name,
			content: Object.entries(written).reduce(
				(xml, [from, to]) => xml.replace(`<v>${from}</v>`, `<v>${to}</v>`),
				content.toString('utf8'),
			),
		})),
	);

describe("an owner's saved layouts", () => {
	it('read debit and credit columns, thousands separators and the account IBAN on a line above the header', () => {
		expect(ROWS_OF(DEBIT_CREDIT, fixture('debit-credit-synthetic.csv'))).toEqual([
			{
				accountIban: 'DE89370400440532013000',
				bank: null,
				accountCurrency: 'EUR',
				rows: [
					['2026-03-02', '-12.50', null],
					['2026-03-03', '-850.00', null],
					['2026-03-04', '2500.00', null],
					['2026-03-05', '-39.99', null],
				],
			},
		]);
	});

	it('read a file that names no account under the layout bank, with a balance and amounts in quotes', () => {
		expect(ROWS_OF(BALANCE, fixture('balance-synthetic.csv'))).toEqual([
			{
				accountIban: null,
				bank: 'Example Bank',
				accountCurrency: 'GBP',
				rows: [
					['2026-03-02', '-4.50', '995.50'],
					['2026-03-03', '-650.00', '345.50'],
					['2026-03-04', '1800.00', '2145.50'],
					['2026-03-05', '-23.10', '2122.40'],
				],
			},
		]);
	});

	it('read a file without a header, and the first sheet of a workbook in either date system', () => {
		const statement = {
			accountIban: null,
			bank: 'Example Bank',
			accountCurrency: 'EUR',
			rows: [
				['2026-03-02', '-12.50', null],
				['2026-03-04', '2500.00', null],
			],
		};
		// Excel: the 1904 date system counts from 1,462 days later, so the same day has a serial 1,462 lower.
		const rows1904 = WORKBOOK_ROWS.map((cells) => cells.map((cell) => (cell === 46083 ? 46083 - 1462 : cell)));

		expect(ROWS_OF(HEADERLESS, fixture('headerless-synthetic.csv'))?.[0].rows).toHaveLength(4);
		expect(ROWS_OF(WORKBOOK, createWorkbook(WORKBOOK_ROWS))).toEqual([statement]);
		expect(ROWS_OF(WORKBOOK, createWorkbook(rows1904, {date1904: true}))).toEqual([statement]);
	});

	it('read a workbook number cell as the digits written in it, rounded half up to eight places', () => {
		const workbook = writtenWorkbook(
			[
				['Example statement'],
				['Date', 'Details', 'Amount'],
				['02/03/2026', 'Example Employer', 98765432.1],
				['03/03/2026', 'Example Shop', 0.123456785],
				['04/03/2026', 'Example Shop', -2.000000005],
				['05/03/2026', 'Example Shop', 100000000.01],
			],
			{'100000000.01': '1.0000000001E8'},
		);

		expect(ROWS_OF(WORKBOOK, workbook)?.[0].rows.map(([, amount]) => amount)).toEqual([
			'98765432.10',
			'0.12345679',
			'-2.00000001',
			'100000000.01',
		]);
	});

	it.each([
		{name: 'an amount of a quadrillion', type: 'C', amount: '1000000000000000'},
		{name: 'an amount that rounds up to a quadrillion', type: 'C', amount: '999999999999999.999999995'},
		{name: 'a negative amount where the type column gives the sign', type: 'D', amount: '-4.5'},
	])('refuse a workbook with $name', ({type, amount}) => {
		const layout: CsvLayout = {
			...WORKBOOK,
			recognize: {header: ['Date', 'Details', 'Type', 'Amount']},
			amount: {kind: 'direction', column: 3, directionColumn: 2, debit: 'D', credit: 'C'},
		};
		const rows = [
			['Example statement'],
			['Date', 'Details', 'Type', 'Amount'],
			['02/03/2026', 'Example Shop', 'D', 12.5],
			['03/03/2026', 'Example Shop', type, 7],
		];

		expect(ROWS_OF(layout, createWorkbook(rows))?.[0].rows).toHaveLength(2);
		expect(refusal(writtenWorkbook(rows, {'7': amount}), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-workbook',
		});
	});

	it('skip the rows a layout marks as not booked yet, and count them', () => {
		// Barclaycard: in its workbook, a payment not booked yet says vorgemerkt and has no second date.
		const workbook = readFileSync(
			join(__dirname, '../../../../../test/fixtures/file-import/barclaycard-pending-synthetic.xlsx'),
		);
		const card: CsvLayout = {
			id: 'learned-card',
			bank: 'Example Bank',
			recognize: {
				header: [
					'Referenznummer',
					'Buchungsdatum',
					'Buchungsdatum',
					'Betrag',
					'Beschreibung',
					'Typ',
					'Status',
					'Kartennummer',
					'Originalbetrag',
					'Mögliche Zahlpläne',
					'Land',
					'Karteninhaber',
					'Kartennetzwerk',
					'Kontaktlose Bezahlung',
					'Details',
				],
			},
			source: 'xlsx',
			skipBefore: 4,
			decimalMark: ',',
			amountStyle: {thousandsSeparator: '.'},
			dateFormat: 'DD.MM.YYYY',
			currency: {fixed: 'EUR'},
			bookingDate: 2,
			transactionDate: 1,
			amount: {kind: 'signed', column: 3},
			counterpartyName: 4,
			description: [14],
		};
		const read = (statement: string | Buffer, readBy: CsvLayout) =>
			readCsvLayout(typeof statement === 'string' ? file(statement) : statement, [readBy], {
				owned: true,
				today: '2026-11-13',
			})?.statements.map(({entriesSkipped, rows}) => [entriesSkipped, rows.map(({amount}) => amount)]);

		expect(read(workbook, {...card, pendingColumn: 6})).toEqual([[1, ['-12.50', '-41.25', '60.00']]]);
		expect(read(workbook, {...card, bookedWords: {column: 6, words: ['Abgerechnet']}})).toEqual([
			[1, ['-12.50', '-41.25', '60.00']],
		]);
		expect(refusal(workbook, [card])).toEqual({code: 'layout_not_recognized', layout: 'learned-card'});

		const dated: CsvLayout = {
			id: 'learned-pending',
			bank: 'Example Bank',
			recognize: {
				header: ['Buchungstag', 'Wertstellung (Valuta)', 'Vorgang', 'Buchungstext', 'Umsatz in EUR', ''],
			},
			delimiter: ';',
			quote: '"',
			encoding: 'windows-1252',
			skipBefore: 1,
			decimalMark: ',',
			amountStyle: {thousandsSeparator: '.'},
			dateFormat: 'DD.MM.YYYY',
			currency: {fixed: 'EUR'},
			bookingDate: 0,
			valueDate: 1,
			amount: {kind: 'signed', column: 4},
			description: [3],
			pendingColumn: 0,
		};
		const text = fixture('comdirect-pending-synthetic.csv');

		expect(read(text, dated)).toEqual([[1, ['-62.10', '2100.00']]]);
		expect(read(text.replace('Example bill"', 'Example bill transakcja nierozliczona"'), dated)).toEqual([
			[2, ['2100.00']],
		]);
		const booked = {...dated};
		delete booked.pendingColumn;
		expect(ownedRefusal(text, [booked])).toEqual({code: 'layout_not_recognized', layout: 'learned-pending'});
		expect(ownedRefusal(text.replace('"-41,25";', '"-41,25";"x";"y";'), [dated])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-pending',
		});
		expect(
			ownedRefusal(text.replace('Example bill";"-62,10";', 'Example bill";"1,00";"-62,10";'), [dated]),
		).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-pending',
		});
	});

	it('join the lines that carry on a row to its description, and skip a pending row with its lines', () => {
		const layout: CsvLayout = {...HEADERLESS, counterpartyName: 3, pendingColumn: 2, continuationColumn: 3};
		const read = (...lines: string[]) =>
			readCsvLayout(file([...lines, ''].join('\n')), [layout], {
				owned: true,
				today: '2026-11-13',
			})?.statements.map(({entriesSkipped, rows}) => [
				entriesSkipped,
				rows.map(({amount, counterpartyName, description}) => [amount, counterpartyName, description]),
			]);

		expect(
			read(
				'2026-10-02;-12.50;EUR;Transfer',
				';;;To: Example Landlord',
				';;;Ref: 10/2026',
				'2026-10-03;-4.20;pending;Card payment',
				';;;Example Cafe',
				'2026-10-04;-8.40;EUR;Card transakcja nierozliczona',
				';;;Example Shop',
				'2026-10-04;-9.90;EUR;Card',
				';;;transakcja nierozliczona',
				'2026-10-05;2500.00;EUR;Salary',
			),
		).toEqual([
			[
				3,
				[
					['-12.50', 'Transfer', 'Transfer To: Example Landlord Ref: 10/2026'],
					['2500.00', 'Salary', 'Salary'],
				],
			],
		]);
	});

	it('refuse a file that ends in a line carrying on a row where the layout skips a footer', () => {
		const layout: CsvLayout = {...HEADERLESS, skipAfter: 1, continuationColumn: 3};
		const rows = '2026-10-02;-12.50;EUR;Transfer\n;;;Ref 10\n';

		expect(ROWS_OF(layout, `${rows}Total;-12.50;;\n`)?.[0].rows).toHaveLength(1);
		expect(ownedRefusal(`${rows};;;Ref 42\n`, [layout])).toEqual({code: 'layout_not_mappable', layout: null});
	});

	it.each([
		{name: 'no row above it', lines: ['Date;Amount;Currency;Text', ';;;Ref 1', '2026-10-02;-12.50;EUR;Shop']},
		{
			name: 'an amount besides its text',
			lines: ['Date;Amount;Currency;Text', '2026-10-02;-12.50;EUR;Shop', ';-4.20;;Cafe'],
		},
		{
			name: 'text in another column',
			lines: ['Date;Amount;Currency;Text', '2026-10-02;-12.50;EUR;Shop', ';;Total;'],
		},
		{
			name: 'another width than the row above it',
			lines: ['Date;Amount;Currency;Text', '2026-10-02;-12.50;EUR;Shop', ';;;Ref 1;'],
		},
	])('refuse a line without a date that has $name', ({lines}) => {
		const layout: CsvLayout = {
			...HEADERLESS,
			recognize: {header: ['Date', 'Amount', 'Currency', 'Text']},
			continuationColumn: 3,
		};

		expect(ownedRefusal([...lines, ''].join('\n'), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-headerless',
		});
	});

	it('refuse a file whose amounts are all zero, and a header without rows', () => {
		const zero = ['Date,Description,Type,Amount,Balance', '02/03/2026,Example,DEB,0.00,1.00', ''].join('\n');
		const nearMiss = {code: 'layout_not_recognized', layout: BALANCE.id};
		expect(refusal(zero, [BALANCE])).toEqual(nearMiss);
		expect(refusal('Date,Description,Type,Amount,Balance\n', [BALANCE])).toEqual(nearMiss);
	});

	it('flag a file whose every date reads day first and month first, with one that reads differently', () => {
		const read = (text: string) =>
			readCsvLayout(file(text), [BALANCE], {owned: true, today: '2026-11-13'})?.dateCheck;

		expect(read(fixture('balance-synthetic.csv'))).toEqual({written: '02/03/2026', date: '2026-03-02'});
		expect(read(fixture('balance-synthetic.csv').replace('05/03/2026', '25/03/2026'))).toBeNull();
	});

	it('are tried after every built-in layout and reader, and read a near miss of a built-in layout', () => {
		const ing = fixture('ing-synthetic.csv');
		const lookalike: CsvLayout = {...CSV_LAYOUTS[0], id: 'learned-ing', bank: 'Example Bank'};
		expect(parseFile(file(ing), [lookalike]).layouts).toEqual(['ing-nl']);

		const moved = ing.replace('"20260305"', '"05-03-2026"');
		expect(refusal(moved)).toEqual({code: 'layout_not_recognized', layout: 'ing-nl'});
		const fixed = {...CSV_LAYOUTS[0], id: 'learned-ing', bank: 'ING'} as CsvLayout;
		expect(refusal(moved, [{...fixed, dateFormat: 'YYYYMMDD'}])).toEqual({
			code: 'layout_not_recognized',
			layout: 'ing-nl',
		});
		const otherDates = moved.replace(/"(\d{4})(\d{2})(\d{2})"/g, '"$3-$2-$1"');
		expect(parseFile(file(otherDates), [{...fixed, dateFormat: 'DD-MM-YYYY'}]).layouts).toEqual(['learned-ing']);
	});

	it('refuse a file whose lines below the table look like rows, rather than skip them', () => {
		const layout: CsvLayout = {...HEADERLESS, id: 'learned-skipping-below', skipAfter: 1};
		const rows = fixture('headerless-synthetic.csv');
		expect(ROWS_OF(layout, `${rows}Example total;-12.50\n`)?.[0].rows).toHaveLength(4);

		expect(refusal(rows, [layout])).toEqual({code: 'layout_not_mappable', layout: null});
		expect(parseFile(file(rows), [layout, HEADERLESS]).layouts).toEqual(['learned-headerless']);
	});

	it('refuse a file whose lines above the table look like rows, rather than skip them', () => {
		const layout: CsvLayout = {...HEADERLESS, id: 'learned-skipping', skipBefore: 2};
		const rows = fixture('headerless-synthetic.csv');
		expect(ROWS_OF(layout, `Example statement\nExample Bank;Example Person\n${rows}`)?.[0].rows).toHaveLength(4);

		expect(refusal(rows, [layout])).toEqual({code: 'layout_not_mappable', layout: null});
		expect(parseFile(file(rows), [layout, HEADERLESS]).layouts).toEqual(['learned-headerless']);
		const header: CsvLayout = {
			...HEADERLESS,
			id: 'learned-header',
			recognize: {header: ['Date', 'Amount', 'Currency', 'Note']},
			dateFormat: 'DD/MM/YYYY',
		};
		const headed = `Date;Amount;Currency;Note\n${rows}`;
		expect(refusal(headed, [header])).toEqual({code: 'layout_not_recognized', layout: 'learned-header'});
		expect(refusal(headed, [header, layout])).toEqual({code: 'layout_not_mappable', layout: null});
	});

	it('leave a table no saved layout reads to the column mapper', () => {
		expect(refusal(fixture('balance-synthetic.csv'), [HEADERLESS])).toEqual({code: 'layout_unknown', layout: null});
		expect(refusal(createWorkbook(WORKBOOK_ROWS))).toEqual({code: 'layout_unknown', layout: null});
		expect(parseFile(createWorkbook(WORKBOOK_ROWS), [WORKBOOK]).layouts).toEqual(['learned-workbook']);
	});
});
