import {propose} from '../../../../../../test/fixtures/proposed-layout.fixture';
import {
	BALANCE,
	DEBIT_CREDIT,
	HEADERLESS,
	ROWS_OF,
	file,
	fixture,
	ownedRefusal,
	refusal,
} from '../../../../../../test/fixtures/saved-csv-layouts.fixture';
import {createWorkbook, createZip} from '../../../../../../test/fixtures/statement-file.fixture';
import {statementFile} from '../../../../../../test/utils/import-files';
import {readZipEntries} from '../containers/zip-reader';
import {parseFile} from '../parse-file';
import {ParseRefusal} from '../parse-result';
import {CsvLayout} from './csv-layout';
import {readCsvLayout} from './csv-layout-reader';
import {CSV_LAYOUTS} from './csv-layouts';
import {sampleTable} from './table-sample';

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
		expect(ROWS_OF(DEBIT_CREDIT, fixture('any-bank/csv-debit-credit'))).toEqual([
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
		expect(ROWS_OF(BALANCE, fixture('any-bank/csv-balance-column'))).toEqual([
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

		expect(ROWS_OF(HEADERLESS, fixture('any-bank/csv-headerless'))?.[0].rows).toHaveLength(4);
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
		const workbook = statementFile('de/barclaycard-de/xlsx-pending');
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
		const text = fixture('de/comdirect/csv-pending');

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

	it('give one date as written and as read, and flag a file whose every date reads day first and month first with one that reads differently', () => {
		const read = (text: string) => {
			const {dateExample, dateCheck} = readCsvLayout(file(text), [BALANCE], {owned: true, today: '2026-11-13'})!;
			return {dateExample, dateCheck};
		};
		const ambiguous = {written: '02/03/2026', date: '2026-03-02'};
		const later = {written: '04/03/2026', date: '2026-03-04'};
		const balances = fixture('any-bank/csv-balance-column');

		expect(read(balances)).toEqual({dateExample: ambiguous, dateCheck: ambiguous});
		expect(read(balances.replace('02/03/2026', '03/03/2026'))).toEqual({dateExample: later, dateCheck: later});
		expect(read(balances.replace('05/03/2026', '25/03/2026'))).toEqual({dateExample: ambiguous, dateCheck: null});
	});

	it('are tried after every built-in layout and reader, and read a near miss of a built-in layout', () => {
		const ing = fixture('nl/ing-nl/csv-9-columns');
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
		const rows = fixture('any-bank/csv-headerless');
		expect(ROWS_OF(layout, `${rows}Example total;-12.50\n`)?.[0].rows).toHaveLength(4);

		expect(refusal(rows, [layout])).toEqual({code: 'layout_not_mappable', layout: null});
		expect(parseFile(file(rows), [layout, HEADERLESS]).layouts).toEqual(['learned-headerless']);
	});

	it('refuse a file whose lines above the table look like rows, rather than skip them', () => {
		const layout: CsvLayout = {...HEADERLESS, id: 'learned-skipping', skipBefore: 2};
		const rows = fixture('any-bank/csv-headerless');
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
		expect(refusal(fixture('any-bank/csv-balance-column'), [HEADERLESS])).toEqual({
			code: 'layout_unknown',
			layout: null,
		});
		expect(refusal(createWorkbook(WORKBOOK_ROWS))).toEqual({code: 'layout_unknown', layout: null});
		expect(parseFile(createWorkbook(WORKBOOK_ROWS), [WORKBOOK]).layouts).toEqual(['learned-workbook']);
	});
});

const DATE_FIRST = [
	'Date;Text;Amount',
	'02/03/2026;Example Shop;-12.50',
	'03/03/2026;Example Cafe;-4.10',
	'04/03/2026;Example Market;-10.00',
];
const TEXT_FIRST = [
	'Text;Date;Amount',
	'Example Shop;02/03/2026;-12.50',
	'Example Cafe;03/03/2026;-4.10',
	'Example Market;04/03/2026;-10.00',
];
const dateFirst = {bookingDate: 0, description: [1], amount: {kind: 'signed' as const, column: 2}};
const textFirst = {bookingDate: 1, description: [0], amount: {kind: 'signed' as const, column: 2}};
const statement = (rows: string[], closing: string) => [...rows, closing].join('\n');
const withoutEnding = (layout: CsvLayout): CsvLayout => {
	const {endsWithLineBreak: _endsWithLineBreak, ...earlier} = layout;
	return earlier;
};
const read = (text: string, layout: CsvLayout) => {
	try {
		return parseFile(file(text), [layout]).statements.flatMap(({rows}) => rows).length;
	} catch (error) {
		if (error instanceof ParseRefusal) return error.code;
		throw error;
	}
};
const readCuts = (text: string, layout: CsvLayout) =>
	Array.from(text, (_, end) => ({end, insideLine: text[end - 1] !== '\n', result: read(text.slice(0, end), layout)}));

describe('a saved layout whose file has a closing line', () => {
	it.each([
		{order: 'date, text, amount', rows: DATE_FIRST, closing: 'Total;;-26.60', answer: dateFirst},
		{order: 'text, date, amount', rows: TEXT_FIRST, closing: ';Total;-26.60', answer: textFirst},
	])('refuses the file cut anywhere when it ended with a line break: $order', ({rows, closing, answer}) => {
		const whole = `${statement(rows, closing)}\n`;
		const {layout} = propose(whole, answer);

		expect(read(whole, layout)).toBe(3);
		const cuts = readCuts(whole, layout);
		expect(cuts.filter(({result}) => typeof result === 'number')).toEqual([]);
		const belowFirstRow = cuts.filter(({end, insideLine}) => insideLine && end > whole.indexOf(rows[2]));
		expect(new Set(belowFirstRow.map(({result}) => result))).toEqual(new Set(['parse_failed']));
	});

	it('refuses a file cut inside its last row when the layout does not say how its file ended', () => {
		const whole = `${statement(DATE_FIRST, 'Total;;-26.60')}\n`;
		const layout = withoutEnding(propose(whole, dateFirst).layout);

		const cuts = readCuts(whole, layout);

		const [lastRow, closing] = [DATE_FIRST[3], 'Total'].map((line) => whole.indexOf(line));
		const resultsOf = (inside: typeof cuts) => new Set(inside.map(({result}) => result));
		expect(resultsOf(cuts.slice(lastRow + 1, closing))).toEqual(new Set(['parse_failed']));
		expect(resultsOf(cuts.slice(closing + 1))).toEqual(new Set([3]));
		expect(cuts.slice(0, lastRow).filter(({result}) => typeof result === 'number')).toEqual([]);
	});

	it.each([
		{date: '4 Mar 2026', dateFormat: 'DD MMM YYYY' as const, cut: '4 Ma'},
		{date: '04-Mar-26', dateFormat: 'DD MMM YY' as const, cut: '04-Mar-'},
		{date: '2026.03.04.', dateFormat: 'YYYY.MM.DD' as const, cut: '2026.03.'},
	])('takes "$cut" on the last line for the start of a date written $dateFormat', ({date, dateFormat, cut}) => {
		const rows = ['Date;Text;Amount', `${date};Example Shop;-12.50`, `${date};Example Cafe;-4.10`];
		const whole = `${statement(rows, 'Total;;-16.60')}\n`;
		const layout = withoutEnding(propose(whole, {...dateFirst, dateFormat}).layout);

		expect(read(whole, layout)).toBe(2);
		expect(read(statement(rows, cut), layout)).toBe('parse_failed');
		expect(read(statement(rows, 'May'), layout)).toBe(2);
	});

	it.each([
		{closing: 'Total;;-26.60', withoutLineBreak: 3},
		{closing: '3;transactions;', withoutLineBreak: 3},
		{closing: '31/03/2026;End of statement;', withoutLineBreak: 'parse_failed'},
	])('reads a whole file that closes with $closing', ({closing, withoutLineBreak}) => {
		const {layout} = propose(`${statement(DATE_FIRST, 'Total;;-26.60')}\n`, dateFirst);
		const unended = propose(statement(DATE_FIRST, 'Total;;-26.60'), dateFirst).layout;

		for (const saved of [layout, unended, withoutEnding(layout)]) {
			expect(read(`${statement(DATE_FIRST, closing)}\n`, saved)).toBe(3);
		}
		for (const saved of [unended, withoutEnding(layout)]) {
			expect(read(statement(DATE_FIRST, closing), saved)).toBe(withoutLineBreak);
		}
	});

	it('takes no amount below the date column for the start of a date written with other separators', () => {
		const whole = statement(TEXT_FIRST, 'Total;26.60');
		const {layout} = propose(whole, textFirst);

		expect(sampleTable(file(whole))).toMatchObject({skipAfter: 1, endsInCutRow: false});
		expect(read(whole, layout)).toBe(3);
		expect(read(statement(TEXT_FIRST, 'Example Market;04/0'), layout)).toBe('parse_failed');
	});

	it('leaves a file it refuses for its ending to the other saved layouts', () => {
		const whole = `${statement(DATE_FIRST, 'Total;;-26.60')}\n`;
		const {layout} = propose(whole, dateFirst);
		const unended: CsvLayout = {...layout, id: 'learned-unended', endsWithLineBreak: false};
		const skipping: CsvLayout = {...layout, id: 'learned-skipping', skipAfter: 2};

		expect(parseFile(file(whole.trimEnd()), [layout, unended]).layouts).toEqual(['learned-unended']);
		expect(refusal(whole.trimEnd(), [skipping, layout])).toEqual({code: 'parse_failed', layout: null});
	});
});

describe('a saved layout whose file ends in an amount', () => {
	const wholeOf = (rows: string[]) => `${rows.join('\n')}\n`;
	const cutsInside = (rows: string[], lastCell: string) => {
		const text = rows.join('\n');
		return Array.from(lastCell, (_, index) => text.slice(0, text.length - lastCell.length + index));
	};
	const BALANCE_LAST = ['Date;Text;Amount;Balance', '02/03/2026;Shop;-12.50;87.50', '03/03/2026;Cafe;-4.10;83.40'];

	it.each([
		{name: 'amount', rows: DATE_FIRST, lastCell: '-10.00', answer: dateFirst},
		{
			name: 'balance',
			rows: BALANCE_LAST,
			lastCell: '83.40',
			answer: {...dateFirst, balance: {column: 3, when: 'after' as const}},
		},
		{
			name: 'money in amount',
			rows: ['Date;Text;Out;In', '02/03/2026;Shop;12.50;0.00', '03/03/2026;Salary;0.00;73.76'],
			lastCell: '73.76',
			answer: {
				...dateFirst,
				amount: {kind: 'debitCredit' as const, moneyOutColumn: 2, moneyInColumn: 3},
			},
		},
	])('refuses the file cut inside its last $name when it ended with a line break', ({rows, lastCell, answer}) => {
		const {layout} = propose(wholeOf(rows), answer);

		expect(read(wholeOf(rows), layout)).toBe(rows.length - 1);
		for (const cut of [...cutsInside(rows, lastCell), rows.join('\n')]) {
			expect([cut, read(cut, layout)]).toEqual([cut, 'parse_failed']);
		}
	});

	it('reads files without a final line break when its own had none, or when it does not say', () => {
		const {layout} = propose(wholeOf(DATE_FIRST), dateFirst);
		const unended = propose(DATE_FIRST.join('\n'), dateFirst).layout;

		for (const saved of [unended, withoutEnding(layout)]) {
			expect(read(wholeOf(DATE_FIRST), saved)).toBe(3);
			expect(read(DATE_FIRST.join('\n'), saved)).toBe(3);
		}
	});

	it('reads a file without a final line break whose last line ends in text, is not booked or carries on a row', () => {
		const textLast = ['Amount;Date;Text', '-12.50;02/03/2026;Example Shop', '-4.10;03/03/2026;Example Cafe'];
		const text = propose(wholeOf(textLast), {
			bookingDate: 1,
			description: [2],
			amount: {kind: 'signed', column: 0},
		}).layout;
		expect(read(textLast.join('\n'), text)).toBe(2);

		const {layout} = propose(wholeOf(DATE_FIRST), dateFirst);
		const pending: CsvLayout = {...layout, pendingColumn: 1};
		expect(read([...DATE_FIRST, '05/03/2026;Pending;-1'].join('\n'), pending)).toBe(3);
		const continued: CsvLayout = {...layout, continuationColumn: 1};
		expect(read([...DATE_FIRST, ';Ref 10;'].join('\n'), continued)).toBe(3);
	});

	it('leaves a file it refuses for its last amount to the other saved layouts', () => {
		const {layout} = propose(wholeOf(DATE_FIRST), dateFirst);
		const unended: CsvLayout = {...layout, id: 'learned-unended', endsWithLineBreak: false};
		const cut = DATE_FIRST.join('\n').slice(0, -1);

		expect(parseFile(file(cut), [layout, unended]).layouts).toEqual(['learned-unended']);
	});

	it('does not recognize a file cut inside its last amount when another row does not read either', () => {
		const {layout} = propose(wholeOf(DATE_FIRST), dateFirst);
		const cut = DATE_FIRST.join('\n').slice(0, -1);

		expect(refusal(cut.replace('02/03/2026', '2026-03-02'), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'proposed',
		});
	});
});
