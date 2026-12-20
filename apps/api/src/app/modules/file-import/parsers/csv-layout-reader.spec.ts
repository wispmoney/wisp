import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {createWorkbook, createZip} from '../../../../../test/fixtures/statement-file.fixture';
import {CsvLayout, MAX_LAYOUT_COLUMNS} from './csv-layout';
import {readCsvLayout} from './csv-layout-reader';
import {CSV_LAYOUTS} from './csv-layouts';
import {parseFile} from './parse-file';
import {ParseRefusal} from './parse-result';
import {readZipEntries} from './zip-reader';

const FIXTURES = join(__dirname, '../../../../../test/fixtures/file-import');
const fixture = (name: string) => readFileSync(join(FIXTURES, name)).toString('latin1');
const file = (text: string) => Buffer.from(text, 'latin1');
const summary = (text: string) =>
	parseFile(file(text)).statements.map(({accountIban, rows}) => ({
		accountIban,
		rows: rows.map(({bookingDate, amount, balanceAfter}) => [bookingDate, amount, balanceAfter]),
	}));

function refusal(text: string | Buffer, owned: CsvLayout[] = []): {code: string; layout: string | null} {
	try {
		parseFile(typeof text === 'string' ? file(text) : text, owned);
	} catch (error) {
		if (error instanceof ParseRefusal) return {code: error.code, layout: error.layout};
		throw error;
	}
	throw new Error('The file was read');
}

function ownedRefusal(text: string, layouts: CsvLayout[]): {code: string; layout: string | null} {
	try {
		const read = readCsvLayout(file(text), layouts, {owned: true, today: '2026-11-13'});
		throw new Error(read ? 'The file was read' : 'No layout claimed the file');
	} catch (error) {
		if (error instanceof ParseRefusal) return {code: error.code, layout: error.layout};
		throw error;
	}
}

const OTHER_BANK_IBAN = 'NL91ABNA0417164300';

describe('bank CSV layouts', () => {
	it('reads the statements of two accounts in one file, in booking order whichever way the file lists them', () => {
		const text = fixture('rabobank-synthetic.csv');
		const [header, ...rows] = text.trimEnd().split('\r\n');

		const forward = summary(text);
		const newestFirst = summary([header, ...rows.reverse(), ''].join('\r\n'));

		expect(forward).toEqual([
			{
				accountIban: 'NL38RABO0300000001',
				rows: [
					['2026-03-02', '-12.50', '987.50'],
					['2026-03-03', '-250.00', '737.50'],
					['2026-03-04', '2500.00', '3237.50'],
					['2026-03-05', '-39.99', '3197.51'],
				],
			},
			{accountIban: 'NL11RABO0300000002', rows: [['2026-03-02', '250.00', '5250.00']]},
		]);
		expect(newestFirst).toEqual(forward);
	});

	it('reads a Windows-1252 layout from a UTF-8 file too, and recognises a header by its trimmed, case-folded cells', () => {
		const rabobank = fixture('rabobank-synthetic.csv');
		const utf8 = Buffer.from(rabobank, 'utf8');
		const ing = fixture('ing-synthetic.csv')
			.replace('"MutatieSoort"', '"Mutatiesoort"')
			.replace('"Datum"', '" DATUM "');

		expect(parseFile(utf8).statements).toEqual(parseFile(file(rabobank)).statements);
		expect(parseFile(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), file(ing)]))).toEqual(
			parseFile(file(fixture('ing-synthetic.csv'))),
		);
	});

	it.each([
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'swapped columns',
			from: '"Af","24,95"',
			to: '"24,95","Af"',
		},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'a date in another format',
			from: '"20260305"',
			to: '"05-03-2026"',
		},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL20INGB0001234567"',
			to: '"NL21INGB0001234567"',
		},
		{layout: 'ing-nl', name: 'ing-synthetic.csv', change: 'an unknown direction', from: '"Af"', to: '"Debit"'},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'a counterparty account that is neither an IBAN nor an account number',
			from: '"NL91ABNA0417164300"',
			to: '"NL91ABNA041716430!"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'swapped columns',
			from: '"2026-03-02","2026-03-02","-12,50"',
			to: '"-12,50","2026-03-02","2026-03-02"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-04","2026-03-04"',
			to: '"04-03-2026","2026-03-04"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a counterparty IBAN that fails its checksum',
			from: 'DE89370400440532013000',
			to: 'DE89370400440532013001',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"+737,50"',
			to: '"+737,05"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'swapped columns',
			from: '"2026-03-02","-4,50"',
			to: '"-4,50","2026-03-02"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-03"',
			to: '"2026/03/03"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a counterparty IBAN that fails its checksum',
			from: 'NL91ABNA0417164300',
			to: 'NL91ABNA0417164301',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a byte that is not UTF-8',
			from: 'Naar bunq',
			to: 'Naar b\xfcnq',
		},
		{
			layout: 'bunq-en',
			name: 'bunq-en-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-05"',
			to: '"20260305"',
		},
		{
			layout: 'bunq-en',
			name: 'bunq-en-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL86BUNQ2000000001"',
			to: '"NL87BUNQ2000000001"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'swapped columns',
			from: '"D";"24,95"',
			to: '"24,95";"D"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'a date in another format',
			from: '"05-03-2026";"EUR"',
			to: '"2026-03-05";"EUR"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL71KNAB0100000001"',
			to: '"NL71KNAB0100000002"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'a currency that is not a code',
			from: '"EUR"',
			to: '"Euro"',
		},
		{layout: 'knab-nl', name: 'knab-synthetic.csv', change: 'a missing column', from: '"Huur maart";', to: ''},
		{
			layout: 'ing-nl-11',
			name: 'ing-11-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"2055,18"',
			to: '"2055,81"',
		},
		{
			layout: 'ing-en-11',
			name: 'ing-en-11-synthetic.csv',
			change: 'an unknown direction',
			from: '"Debit"',
			to: '"Af"',
		},
		{
			layout: 'ing-en',
			name: 'ing-en-9-synthetic.csv',
			change: 'a date in another format',
			from: '"20261014"',
			to: '"14-10-2026"',
		},
		{
			layout: 'rabobank-en',
			name: 'rabobank-en-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"+1500,00"',
			to: '"+1500,01"',
		},
		{
			layout: 'rabobank-creditcard',
			name: 'rabobank-creditcard-synthetic.csv',
			change: 'a currency that is not a code',
			from: '"EUR","9999"',
			to: '"Euro","9999"',
		},
		{
			layout: 'bunq-en-7',
			name: 'bunq-en-7-synthetic.csv',
			change: 'a misgrouped thousands separator',
			from: '"2.500,00"',
			to: '"25.00,00"',
		},
		{
			layout: 'knab-nl-no-preamble',
			name: 'knab-no-preamble-synthetic.csv',
			change: 'an unknown direction',
			from: '"D";"7,80"',
			to: '"X";"7,80"',
		},
	])('refuses a $layout file with $change as layout_not_recognized', ({layout, name, from, to}) => {
		const text = fixture(name);
		expect(text).toContain(from);

		expect(refusal(text.replace(from, to))).toEqual({code: 'layout_not_recognized', layout});
	});

	it('skips and counts the rows not booked yet: a pending status, a status outside the booked words, a date that says offen, a description ending', () => {
		const read = (name: string) =>
			parseFile(file(fixture(name))).statements.map(({entriesSkipped, rows}) => [
				entriesSkipped,
				rows.map(({amount}) => amount),
			]);

		expect(read('dkb-synthetic.csv')).toEqual([[1, ['-1060.00', '2500.00']]]);
		expect(read('bnp-paribas-fortis-be-synthetic.csv')).toEqual([[1, ['-1060.00', '2500.00', '-50.00']]]);
		expect(read('comdirect-synthetic.csv')).toEqual([[1, ['-1060.00', '2500.00']]]);
		expect(read('mbank-pl-synthetic.csv')).toEqual([[1, ['-62.10', '2500.00', '-12.50']]]);
	});

	it('refuses a file whose rows name two accounts in the column that names one as several_accounts', () => {
		const text = fixture('ing-at-synthetic.csv');
		const lines = text.split('\n');
		lines[2] = lines[2].replace('00012345678', '00087654321');

		expect(refusal(lines.join('\n'))).toEqual({code: 'several_accounts', layout: null});
		lines[2] = lines[2].replace('00087654321', '');
		expect(summary(lines.join('\n'))).toHaveLength(1);
	});

	it('leaves a file without a header whose one-account column differs from row to row to the other readers', () => {
		const text = fixture('easybank-at-creditcard-synthetic.csv');
		let row = 0;
		const references = text.replace(/^99900012345;/gm, () => `REF${++row};`);

		expect(refusal(references)).toEqual({code: 'layout_unknown', layout: null});
	});

	it.each([
		{
			change: 'a balance that does not follow the amounts',
			from: 'EUR,50.00,EUR,2500.00',
			to: 'EUR,51.00,EUR,2500.00',
		},
		{change: 'a date in another format', from: '02-03-2026,NL33', to: '2026-03-02,NL33'},
		{change: 'an account IBAN that fails its checksum', from: 'NL33ASNB0700000001', to: 'NL34ASNB0700000001'},
		{change: 'the account of another bank', from: /NL33ASNB0700000001/g, to: OTHER_BANK_IBAN},
	])(
		'leaves an ASN Bank file with $change unclaimed, since the export has no header, as a table of no known layout',
		({from, to}) => {
			const text = fixture('asn-synthetic.csv');
			expect(text).toMatch(from);

			expect(refusal(text.replace(from, to))).toEqual({code: 'layout_unknown', layout: null});
		},
	);

	it.each([
		{
			change: 'a BIC beside an IBAN that fails its checksum',
			from: 'INGBNL2A NL91ABNA0417164300',
			to: 'INGBNL2A NL91ABNA0417164301',
		},
		{change: 'the account of another bank', from: /NL42TRIO0390000101/g, to: OTHER_BANK_IBAN},
	])('leaves a Triodos Bank file with $change unclaimed, as a table of no known layout', ({from, to}) => {
		const text = fixture('triodos-synthetic.csv');
		expect(text).toMatch(from);

		expect(refusal(text.replace(from, to))).toEqual({code: 'layout_unknown', layout: null});
	});

	it('leaves a file with a known header and a quoted field left open to the other readers', () => {
		const text = `${fixture('knab-synthetic.csv')}\n"Example Shop`;

		expect(refusal(text)).toEqual({code: 'unsupported_format', layout: null});
	});

	it.each([
		{
			name: 'any CSV with as many columns',
			text: `${Array.from({length: 19}, (_, index) => `c${index}`).join(',')}\n`,
		},
		{name: 'a file without rows', text: '\n\n'},
		{
			name: 'a table wider than any layout',
			text: Array.from({length: 2}, (_, row) =>
				Array.from({length: MAX_LAYOUT_COLUMNS + 1}, (_, column) => `${row}${column}`).join(','),
			).join('\n'),
		},
	])('leaves $name to no layout', ({text}) => {
		expect(refusal(text)).toEqual({code: 'unsupported_format', layout: null});
	});
});

const DEBIT_CREDIT: CsvLayout = {
	id: 'learned-debit-credit',
	bank: 'Example Bank',
	recognize: {
		header: ['Buchungstag', 'Valuta', 'Auftraggeber/Empfänger', 'Verwendungszweck', 'Soll', 'Haben', 'Währung'],
	},
	delimiter: ';',
	quote: '"',
	encoding: 'utf-8',
	skipBefore: 3,
	decimalMark: ',',
	amountStyle: {thousandsSeparator: '.'},
	dateFormat: 'DD.MM.YYYY',
	accountIbanLine: 1,
	currency: {column: 6},
	bookingDate: 0,
	valueDate: 1,
	amount: {kind: 'debitCredit', debitColumn: 4, creditColumn: 5},
	counterpartyName: 2,
	description: [3],
};
const BALANCE: CsvLayout = {
	id: 'learned-balance',
	bank: 'Example Bank',
	recognize: {header: ['Date', 'Description', 'Type', 'Amount', 'Balance']},
	delimiter: ',',
	quote: '"',
	encoding: 'utf-8',
	decimalMark: '.',
	amountStyle: {thousandsSeparator: ','},
	dateFormat: 'DD/MM/YYYY',
	currency: {fixed: 'GBP'},
	bookingDate: 0,
	amount: {kind: 'signed', column: 3},
	balance: {column: 4, when: 'after'},
	description: [1],
};
const HEADERLESS: CsvLayout = {
	id: 'learned-headerless',
	bank: 'Example Bank',
	recognize: {columnCount: 4},
	delimiter: ';',
	quote: '"',
	encoding: 'utf-8',
	decimalMark: '.',
	dateFormat: 'YYYY-MM-DD',
	currency: {column: 2},
	bookingDate: 0,
	amount: {kind: 'signed', column: 1},
	description: [3],
};
const FIXTURE_FILES = new Map([
	[DEBIT_CREDIT, 'debit-credit-synthetic.csv'],
	[BALANCE, 'balance-synthetic.csv'],
	[HEADERLESS, 'headerless-synthetic.csv'],
]);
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
const ROWS_OF = (layout: CsvLayout, text: string | Buffer, today = '2026-11-13') =>
	readCsvLayout(typeof text === 'string' ? file(text) : text, [layout], {owned: true, today})?.statements.map(
		({accountIban, bank, accountCurrency, rows}) => ({
			accountIban,
			bank,
			accountCurrency,
			rows: rows.map(({bookingDate, amount, balanceAfter}) => [bookingDate, amount, balanceAfter]),
		}),
	) ?? null;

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

	it('skip the rows a status column marks as not booked yet, and count them', () => {
		// Barclaycard: in its workbook, a payment not booked yet says vorgemerkt and has no second date.
		const workbook = readFileSync(join(FIXTURES, 'barclaycard-pending-synthetic.xlsx'));
		const layout: CsvLayout = {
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
		const read = (pendingColumn?: number) =>
			readCsvLayout(workbook, [{...layout, ...(pendingColumn === undefined ? {} : {pendingColumn})}], {
				owned: true,
				today: '2026-11-13',
			})?.statements.map(({entriesSkipped, rows}) => [entriesSkipped, rows.map(({amount}) => amount)]);

		expect(read(6)).toEqual([[1, ['-12.50', '-41.25', '60.00']]]);
		expect(refusal(workbook, [layout])).toEqual({code: 'layout_not_recognized', layout: 'learned-card'});
	});

	it('skip the rows a date column marks as not booked yet', () => {
		const layout: CsvLayout = {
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

		expect(ROWS_OF(layout, text)?.[0].rows.map(([, amount]) => amount)).toEqual(['-62.10', '2100.00']);
		const booked = {...layout};
		delete booked.pendingColumn;
		expect(ownedRefusal(text, [booked])).toEqual({code: 'layout_not_recognized', layout: 'learned-pending'});
		expect(ownedRefusal(text.replace('"-41,25";', '"-41,25";"x";"y";'), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-pending',
		});
		expect(
			ownedRefusal(text.replace('Example bill";"-62,10";', 'Example bill";"1,00";"-62,10";'), [layout]),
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

	describe('with lines named like an opening or closing balance', () => {
		const layout: CsvLayout = {
			...HEADERLESS,
			recognize: {header: ['Date', 'Value date', 'Amount', 'Text', 'Note', 'Status']},
			currency: {fixed: 'EUR'},
			valueDate: 1,
			amount: {kind: 'signed', column: 2},
			pendingColumn: 5,
		};
		const shop = '2026-10-02;2026-10-02;-12.50;Shop;;';
		const cafe = '2026-10-03;2026-10-03;-4.20;Cafe;;';
		const text = (...lines: string[]) => ['Date;Value date;Amount;Text;Note;Status', ...lines, ''].join('\n');
		const read = (lines: string[], read: CsvLayout, owned = true) =>
			readCsvLayout(file(text(...lines)), [read], {owned, today: '2026-11-13'})?.statements.map(
				({entriesSkipped, rows}) => [entriesSkipped, rows.map(({amount}) => amount)],
			);

		const opening = '2026-10-01;;900.00;Opening balance;;';
		const closing = '2026-10-31;;883.30;Closing balance;;';

		it.each<{name: string; lines: string[]; columns?: Partial<CsvLayout>; rows: [number, string[]]}>([
			{
				name: 'leave out the two lines around rows that add up, in any case and between stray punctuation',
				lines: ['2026-10-01;;900.00;|Opening Balance:;;', shop, cafe, '2026-10-31;;883.30|;CLOSING BALANCE;;'],
				rows: [0, ['-12.50', '-4.20']],
			},
			{
				name: 'leave them out of a file that lists the newest first',
				lines: [closing, cafe, shop, opening],
				rows: [0, ['-4.20', '-12.50']],
			},
			{
				name: 'leave them out where other rows have no value date either',
				lines: [opening, shop, '2026-10-03;;-4.20;Cafe;;', closing],
				rows: [0, ['-12.50', '-4.20']],
			},
			{
				name: 'leave them out when the layout reads the booking date as the value date too',
				lines: [opening, shop, cafe, closing],
				columns: {valueDate: 0},
				rows: [0, ['-12.50', '-4.20']],
			},
			{
				name: 'leave them out when their name fills both text columns',
				lines: [
					'2026-10-01;;900.00;Opening balance;Opening balance;',
					shop,
					cafe,
					'2026-10-31;;883.30;Closing balance;Closing balance;',
				],
				columns: {counterpartyName: 4},
				rows: [0, ['-12.50', '-4.20']],
			},
			{
				name: 'leave them out when their name is in a column the layout does not read',
				lines: [opening, shop, cafe, closing],
				columns: {description: []},
				rows: [0, ['-12.50', '-4.20']],
			},
			{
				name: 'leave them out when their name is in the column of the payer or the payee',
				lines: ['2026-10-01;;10.00;;Opening balance;', shop, '2026-10-31;;-2.50;Closing balance;;'],
				columns: {description: [], counterpartyName: {moneyIn: 4, moneyOut: 3}},
				rows: [0, ['-12.50']],
			},
			{
				name: 'leave them out of an overdrawn account, with the balances in the money out column',
				lines: [
					'2026-10-01;;900.00;Opening balance;;',
					'2026-10-02;2026-10-02;12.50;Shop;;',
					'2026-10-31;;912.50;Closing balance;;',
				],
				columns: {amount: {kind: 'debitCredit', debitColumn: 2, creditColumn: 4}},
				rows: [0, ['-12.50']],
			},
			{
				name: 'read a longer text as a payment',
				lines: ['2026-10-01;;900.00;Saldo finale fattura 12;;', shop],
				rows: [0, ['900.00', '-12.50']],
			},
			{
				name: 'read a line with a value date as a payment',
				lines: ['2026-10-01;2026-10-01;900.00;Saldo finale;;', shop],
				rows: [0, ['900.00', '-12.50']],
			},
			{
				name: 'read a line that also names the other party as a payment',
				lines: ['2026-10-01;;900.00;Closing balance;Example Person;', shop],
				columns: {counterpartyName: 4},
				rows: [0, ['900.00', '-12.50']],
			},
			{
				name: 'skip a pending line as any pending row, outside the sum',
				lines: [opening, shop, '2026-10-05;;900.00;Closing balance;;Pending', cafe, closing],
				rows: [1, ['-12.50', '-4.20']],
			},
		])('$name', ({lines, columns, rows}) => {
			expect(read(lines, {...layout, ...columns})).toEqual([rows]);
		});

		it.each<{name: string; lines: string[]; columns?: Partial<CsvLayout>; refused?: object}>([
			{name: 'do not add up with the rows', lines: [opening, shop, closing]},
			{name: 'are only one', lines: [shop, cafe, closing]},
			{name: 'are both an opening balance', lines: [opening, shop, cafe, closing.replace('Closing', 'Opening')]},
			{name: 'add up but have a row above them', lines: [cafe, opening, shop, closing]},
			{name: 'add up but have a row below them', lines: [opening, shop, closing, cafe]},
			{name: 'add up but have a third between them', lines: [opening, shop, closing, cafe, closing]},
			{name: 'have no date', lines: [opening, shop, cafe, ';;883.30;Closing balance;;']},
			{name: 'have no amount', lines: [opening, shop, cafe, '2026-10-31;;ref-883.30;Closing balance;;']},
			{
				name: 'are in another currency than the rows',
				lines: [opening, shop, cafe, closing].map((line, index) =>
					line.replace(/;$/, index % 3 === 0 ? ';USD' : ';EUR'),
				),
				columns: {currency: {column: 5}, pendingColumn: undefined},
			},
			{name: 'are cut short', lines: [opening, shop, cafe, '2026-10-31;;883.30;Closing balance']},
			{
				name: 'add up but have more text on the line below',
				lines: [opening, shop, cafe, closing, ';;;Invoice 42;;'],
				columns: {continuationColumn: 3},
			},
			{
				name: 'are unsigned in a money out column whose rows are negative',
				lines: [
					'2026-10-01;;100.00;Opening balance;;',
					'2026-10-02;2026-10-02;-10.00;Shop;;',
					'2026-10-31;;90.00;Closing balance;;',
				],
				columns: {amount: {kind: 'debitCredit', debitColumn: 2, creditColumn: 4}},
			},
			{
				name: 'are unsigned in a money out column that no row fills',
				lines: [
					'2026-10-01;;900.00;Opening balance;;',
					'2026-10-02;2026-10-02;;Refund;16.70;',
					'2026-10-31;;883.30;Closing balance;;',
				],
				columns: {amount: {kind: 'debitCredit', debitColumn: 2, creditColumn: 4}},
			},
			{
				name: 'name another account than the rows',
				lines: [opening, shop, cafe, closing].map((line, index) =>
					line.replace(/;;$/, index % 3 === 0 ? ';EXAMPLE-A;' : ';EXAMPLE-B;'),
				),
				columns: {oneAccountColumn: 4},
				refused: {code: 'several_accounts', layout: null},
			},
		])('refuse a file where they $name', ({lines, columns, refused}) => {
			expect(ownedRefusal(text(...lines), [{...layout, ...columns}])).toEqual(
				refused ?? {code: 'layout_not_recognized', layout: 'learned-headerless'},
			);
		});

		it('leave them as rows to a built-in layout', () => {
			expect(read([shop, '2026-10-31;;883.30;Closing balance;;'], layout, false)).toEqual([
				[0, ['-12.50', '883.30']],
			]);
		});
	});

	it("read the other party from the payer's columns on money in and the payee's on money out", () => {
		// Oberbank: payer and payee each with a name and an account; the holder fills one side of every row.
		const layout: CsvLayout = {
			id: 'learned-payer-payee',
			bank: 'Example Bank',
			recognize: {
				header: [
					'Buchungsdatum',
					'Wertstellung',
					'Betrag',
					'Währung',
					'Auftraggebername',
					'Auftraggeber IBAN/Kto.Nr.',
					'Auftraggeber BIC/BLZ',
					'Empfängername',
					'Empfänger IBAN/Kto.Nr.',
					'Empfänger BIC/BLZ',
					'Text',
					'Verwendungszweck',
				],
			},
			delimiter: ';',
			quote: '"',
			encoding: 'windows-1252',
			decimalMark: ',',
			amountStyle: {thousandsSeparator: '.'},
			dateFormat: 'DD.MM.YYYY',
			currency: {column: 3},
			bookingDate: 0,
			valueDate: 1,
			amount: {kind: 'signed', column: 2},
			counterpartyName: {moneyIn: 4, moneyOut: 7},
			counterpartyIban: {moneyIn: 5, moneyOut: 8},
			description: [10, 11],
		};

		expect(
			readCsvLayout(file(fixture('oberbank-payer-payee-synthetic.csv')), [layout], {
				owned: true,
				today: '2026-11-13',
			})?.statements[0].rows.map(({amount, counterpartyName, counterpartyIban}) => [
				amount,
				counterpartyName,
				counterpartyIban,
			]),
		).toEqual([
			['2100.00', 'Example Employer GmbH', 'GB33BUKB20201555555555'],
			['-850.00', 'Example Landlord', 'NL91ABNA0417164300'],
			['-41.25', null, null],
		]);
	});

	it('read an empty value date as none, and refuse an empty booking date', () => {
		// N26: leaves the value date of a card payment empty.
		const layout: CsvLayout = {
			id: 'learned-value-dates',
			bank: 'Example Bank',
			recognize: {
				header: [
					'Booking Date',
					'Value Date',
					'Partner Name',
					'Partner Iban',
					'Type',
					'Payment Reference',
					'Account Name',
					'Amount (EUR)',
					'Original Amount',
					'Original Currency',
					'Exchange Rate',
				],
			},
			delimiter: ',',
			quote: '"',
			encoding: 'utf-8',
			decimalMark: '.',
			dateFormat: 'YYYY-MM-DD',
			currency: {fixed: 'EUR'},
			bookingDate: 0,
			valueDate: 1,
			amount: {kind: 'signed', column: 7},
			counterpartyName: 2,
			counterpartyIban: 3,
			description: [5],
		};
		const text = fixture('n26-empty-value-date-synthetic.csv');

		expect(
			readCsvLayout(file(text), [layout], {owned: true, today: '2026-11-13'})?.statements[0].rows.map(
				({bookingDate, valueDate}) => [bookingDate, valueDate],
			),
		).toEqual([
			['2026-10-01', '2026-10-01'],
			['2026-10-02', null],
			['2026-10-04', null],
		]);
		expect(ownedRefusal(text.replace('2026-10-02,,', ',,'), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-value-dates',
		});
	});

	it.each([
		{
			name: 'parentheses, a trailing minus and currency symbols',
			cells: ['(4.50)', '650.00-', '£1,800.00', '-£23.10'],
			amounts: ['-4.50', '-650.00', '1800.00', '-23.10'],
		},
		{
			name: 'a currency code and a time after the date',
			cells: ['GBP -4.50', '-650.00 GBP', '1,800.00', '-23.10'],
			amounts: ['-4.50', '-650.00', '1800.00', '-23.10'],
			dates: ['02/03/2026 09:15', '03/03/2026 23:59:59', '04/03/2026', '05/03/2026 8:00 AM'],
		},
	])('read amounts with $name', ({cells, amounts, dates}) => {
		const text = [
			'Date,Description,Type,Amount',
			...cells.map((amount, index) => `${dates?.[index] ?? `0${index + 2}/03/2026`},Example,DEB,"${amount}"`),
			'',
		].join('\n');
		const layout: CsvLayout = {
			...BALANCE,
			recognize: {header: ['Date', 'Description', 'Type', 'Amount']},
			balance: undefined,
		};
		delete layout.balance;

		expect(ROWS_OF(layout, Buffer.from(text, 'utf8'))?.[0].rows.map(([, amount]) => amount)).toEqual(amounts);
	});

	it.each([
		{name: 'a row with both debit and credit', layout: DEBIT_CREDIT, from: '12,50;;EUR', to: '12,50;1,00;EUR'},
		{name: 'a row with neither debit nor credit', layout: DEBIT_CREDIT, from: '12,50;;EUR', to: ';;EUR'},
		{name: 'a line without an IBAN', layout: DEBIT_CREDIT, from: 'DE89 3704 0044 0532 0130 00', to: 'Girokonto'},
		{name: 'an IBAN that fails its checksum', layout: DEBIT_CREDIT, from: 'DE89 3704', to: 'DE88 3704'},
		{name: 'a misgrouped thousands separator', layout: DEBIT_CREDIT, from: '2.500,00', to: '25.00,00'},
		{name: 'a balance that does not follow', layout: BALANCE, from: '345.50', to: '345.60'},
		{name: 'a date in another format', layout: BALANCE, from: '03/03/2026', to: '2026-03-03'},
		{
			name: 'a date before 1990',
			layout: BALANCE,
			from: '02/03/2026,EXAMPLE CAFE,DEB,-4.50,995.50',
			to: '02/03/1989,EXAMPLE CAFE,DEB,-4.50,995.50',
		},
		{name: 'a date over a year ahead', layout: BALANCE, from: '05/03/2026', to: '05/03/2028'},
		{
			name: 'a third column that does not read',
			layout: HEADERLESS,
			from: '2026-03-03;-850.00;EUR',
			to: '2026-03-03;-850.00;Euro',
		},
	])('refuse a file with $name', ({layout, from, to}) => {
		const text = fixture(FIXTURE_FILES.get(layout)!);
		expect(text).toContain(from);

		expect(refusal(text.replace(from, to), [layout])).toEqual(
			'header' in layout.recognize
				? {code: 'layout_not_recognized', layout: layout.id}
				: {code: 'layout_unknown', layout: null},
		);
	});

	it('read a negative entry by its sign: a negative money in is money out, a negative money out is money in', () => {
		const layout: CsvLayout = {
			id: 'learned-reversals',
			bank: 'Example Bank',
			recognize: {header: ['Date', 'Out', 'In', 'Balance']},
			delimiter: ';',
			quote: '"',
			encoding: 'utf-8',
			decimalMark: ',',
			dateFormat: 'DD.MM.YYYY',
			currency: {fixed: 'EUR'},
			bookingDate: 0,
			amount: {kind: 'debitCredit', debitColumn: 1, creditColumn: 2},
			balance: {column: 3, when: 'after'},
			description: [],
		};
		const file = (balances: string[]) =>
			[
				'Date;Out;In;Balance',
				`01.03.2026;10,00;;${balances[0]}`,
				`02.03.2026;;-5,00;${balances[1]}`,
				`03.03.2026;-2,00;;${balances[2]}`,
				'',
			].join('\n');

		expect(ROWS_OF(layout, file(['90,00', '85,00', '87,00']))?.[0].rows).toEqual([
			['2026-03-01', '-10.00', '90.00'],
			['2026-03-02', '-5.00', '85.00'],
			['2026-03-03', '2.00', '87.00'],
		]);
		expect(refusal(file(['90,00', '95,00', '93,00']), [layout])).toEqual({
			code: 'layout_not_recognized',
			layout: 'learned-reversals',
		});
	});

	describe('with money out and money in columns', () => {
		const layout = (balance: boolean): CsvLayout => ({
			id: 'learned-sides',
			bank: 'Example Bank',
			recognize: {header: balance ? ['Date', 'Out', 'In', 'Balance'] : ['Date', 'Out', 'In']},
			delimiter: ';',
			quote: '"',
			encoding: 'utf-8',
			decimalMark: ',',
			dateFormat: 'DD.MM.YYYY',
			currency: {fixed: 'EUR'},
			bookingDate: 0,
			amount: {kind: 'debitCredit', debitColumn: 1, creditColumn: 2},
			...(balance ? {balance: {column: 3, when: 'after' as const}} : {}),
			description: [],
		});
		const file = (rows: string[], balance = false) =>
			[balance ? 'Date;Out;In;Balance' : 'Date;Out;In', ...rows, ''].join('\n');
		const amounts = (text: string, balance = false) =>
			ROWS_OF(layout(balance), text)?.[0].rows.map(([, amount]) => amount);

		it('read a money out column written all negative as money out, by size', () => {
			expect(
				amounts(file(['01.03.2026;-10,00;', '02.03.2026;;5,00', '03.03.2026;-2,50;', '04.03.2026;0,00;1,00'])),
			).toEqual(['-10.00', '5.00', '-2.50', '1.00']);
		});

		it('read a negative entry among positive money out as money in, a reversal', () => {
			expect(amounts(file(['01.03.2026;10,00;', '02.03.2026;-2,00;', '03.03.2026;;5,00']))).toEqual([
				'-10.00',
				'2.00',
				'5.00',
			]);
			expect(amounts(file(['01.03.2026;-2,00;', '02.03.2026;10,00;']))).toEqual(['2.00', '-10.00']);
		});

		it('keep the balance check on the amounts as read, and refuse balances that contradict them', () => {
			const allNegative = (balances: string[]) =>
				file(
					[
						`01.03.2026;-10,00;;${balances[0]}`,
						`02.03.2026;;5,00;${balances[1]}`,
						`03.03.2026;-2,50;;${balances[2]}`,
					],
					true,
				);
			const reversal = (balances: string[]) =>
				file(
					[
						`01.03.2026;10,00;;${balances[0]}`,
						`02.03.2026;-2,00;;${balances[1]}`,
						`03.03.2026;;5,00;${balances[2]}`,
					],
					true,
				);

			expect(amounts(allNegative(['90,00', '95,00', '92,50']), true)).toEqual(['-10.00', '5.00', '-2.50']);
			expect(amounts(reversal(['90,00', '92,00', '97,00']), true)).toEqual(['-10.00', '2.00', '5.00']);
			const nearMiss = {code: 'layout_not_recognized', layout: 'learned-sides'};
			expect(refusal(allNegative(['110,00', '115,00', '117,50']), [layout(true)])).toEqual(nearMiss);
			expect(refusal(reversal(['90,00', '88,00', '93,00']), [layout(true)])).toEqual(nearMiss);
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
