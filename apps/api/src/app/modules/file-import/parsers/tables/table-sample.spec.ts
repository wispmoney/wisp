import {createWorkbook, createZip} from '../../../../../../test/fixtures/statement-file.fixture';
import {statementFile} from '../../../../../../test/utils/import-files';
import {validateSampleOutput} from '../../runner/validate-parse-output';
import {toMapperInput} from '../../saved-layouts/mapper/layout-mapper.contract';
import {readZipEntries} from '../containers/zip-reader';
import {parseFile} from '../parse-file';
import {ParseRefusal} from '../parse-result';
import {maskTable} from './table-mask';
import {sampleTable} from './table-sample';

describe('maskTable', () => {
	it('masks letters by case and digits, keeps punctuation, spaces and length, and cuts a cell at 60 characters', () => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: [['Ünïcode Ex-Shop 12,50 €', 'x'.repeat(70)]],
			linesBelow: [],
			columnCount: 2,
		});

		expect(masked.rows).toEqual([['Aaaaaaa Aa-Aaaa 99,99 €', 'a'.repeat(60)]]);
	});

	it('sends header cells, currency codes and the words of a direction column as written', () => {
		const rows = [
			['Af', 'EUR', 'Jan Example', '1,00'],
			['Bij', 'EUR', 'Example Cafe', '2,00'],
			['Af', 'USD', 'Example Shop', '3,00'],
			['Bij', 'EUR', 'Example Bar', '4,00'],
		];
		const masked = maskTable({
			header: ['Af Bij', 'Munt', `Naam ${'n'.repeat(90)}`, 'Bedrag'],
			headerAsWritten: true,
			linesAbove: [{line: 0, cells: ['Rekening NL91ABNA0417164300', 'EUR']}],
			rows,
			linesBelow: [['Totaal', '10,00']],
			columnCount: 4,
		});

		expect(masked).toEqual({
			header: ['Af Bij', 'Munt', `Naam ${'n'.repeat(75)}`, 'Bedrag'],
			linesAbove: [{line: 0, cells: ['Aaaaaaaa AA99AAAA9999999999', 'EUR']}],
			rows: [
				['Af', 'EUR', 'Aaa Aaaaaaa', '9,99'],
				['Bij', 'EUR', 'Aaaaaaa Aaaa', '9,99'],
				['Bij', 'EUR', 'Aaaaaaa Aaa', '9,99'],
			],
			linesBelow: [['Aaaaaa', '99,99']],
			columnShapes: ['Aa', 'AAA', 'Aaa Aaaaaaa', '9,99'],
			columns: expect.any(Array),
		});
	});

	it.each([
		{name: 'no value written twice', column: ['Jan Example', 'Example Shop', 'Example Bar']},
		{name: 'a value with a digit', column: ['Example 1', 'Example 1', 'Example 1']},
		{name: 'a value over 12 characters', column: ['Example Lender', 'Example Lender', 'Example Lender']},
		{name: 'two short names, one written twice', column: ['Corner Shop', 'Gym Club', 'Corner Shop']},
		{name: 'one short name on every row', column: ['Example', 'Example', 'Example']},
	])('masks every value of a column with $name', ({column}) => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: column.map((value) => [value, '1']),
			linesBelow: [],
			columnCount: 2,
		});

		for (const [value] of masked.rows) expect(value).toMatch(/^[aA9 ]+$/);
	});

	it.each([
		{name: 'D and C', column: ['D', 'C', 'D'], sent: ['D', 'C', 'D']},
		{name: 'Debit and Credit, each written once', column: ['Debit', 'Credit'], sent: ['Debit', 'Credit']},
		{name: 'Soll and Haben', column: ['Soll', 'Haben', 'Haben'], sent: ['Soll', 'Haben', 'Haben']},
		{
			name: 'a date column that says offen until the payment is booked',
			column: ['offen', '05.10.2026', '02.10.2026'],
			sent: ['offen', '99.99.9999', '99.99.9999'],
		},
		{
			name: 'a status word beside a name, which stays masked',
			column: ['Gebucht', 'Example', 'VORGEMERKT'],
			sent: ['Gebucht', 'Aaaaaaa', 'VORGEMERKT'],
		},
	])('sends the words of a direction or status column as written: $name', ({column, sent}) => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: column.map((value) => [value]),
			linesBelow: [],
			columnCount: 1,
		});

		expect(masked.rows.map(([value]) => value)).toEqual(sent);
	});

	it('masks a header cell with any numeral, digits or not, an email address or a web address, and sends the others as written', () => {
		const sample = sampleTable(
			Buffer.from(
				[
					'Datum;Betrag;Rekening NL91ABNA0417164300;Saldo ²;Rate ½;Teil Ⅻ;Saldo user@example.com;Von www.example.com;Aus https://example.com/a',
					'2026-03-02;-12.50;x;x;x;x;x;x;x',
					'2026-03-03;-4.20;x;x;x;x;x;x;x',
					'',
				].join('\n'),
			),
		)!;
		const sent = JSON.stringify(toMapperInput(sample));

		expect(JSON.parse(sent).header).toEqual([
			'Datum',
			'Betrag',
			'Aaaaaaaa AA99AAAA9999999999',
			'Aaaaa 9',
			'Aaaa 9',
			'Aaaa 9',
			'Aaaaa aaaa@aaaaaaa.aaa',
			'Aaa aaa.aaaaaaa.aaa',
			'Aaa aaaaa://aaaaaaa.aaa/a',
		]);
		expect(sent).not.toMatch(/NL91|0417|²|½|Ⅻ|example/);
	});

	it('lists the distinct shapes each column takes over the whole table, most frequent first, and whether it repeats one value', () => {
		const iban = 'DE89370400440532013000';
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: [
				['12,50', iban, 'Af', 'Example Shop'],
				['1.234,56', iban, 'Bij', 'Example Shop'],
				['', iban, 'Af', 'x'.repeat(70)],
				['3,40', iban, 'Af', 'EUR'],
			],
			linesBelow: [],
			columnCount: 4,
		});

		expect(masked.columns).toEqual([
			{shapes: ['99,99', '9.999,99', '', '9,99'], sameValue: false},
			{shapes: ['AA99999999999999999999'], sameValue: true},
			{shapes: ['Aa', 'Aaa'], sameValue: false},
			{shapes: ['Aaaaaaa Aaaa', 'a'.repeat(60), 'AAA'], sameValue: false},
		]);
		expect(JSON.stringify(masked.columns)).not.toMatch(/Example|DE89|Bij|EUR|1|2|3|4|5/);
	});

	it('keeps at most six shapes of a column, the empty one always among them, and needs three rows for one value', () => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: [
				...['1', '22', '333', '4444', '55555', '666666', '7777777'].flatMap((value) => [[value], [value]]),
				[''],
			],
			linesBelow: [],
			columnCount: 1,
		});
		expect(masked.columns[0].shapes).toEqual(['9', '99', '999', '9999', '99999', '']);

		const twoRows = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: [['X'], ['X']],
			linesBelow: [],
			columnCount: 1,
		});
		expect(twoRows.columns).toEqual([{shapes: ['A'], sameValue: false}]);
		const threeRows = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [],
			rows: [['X'], [''], ['X'], ['X']],
			linesBelow: [],
			columnCount: 1,
		});
		expect(threeRows.columns).toEqual([{shapes: ['A', ''], sameValue: true}]);
	});

	it('keeps the first, middle and last rows only, the 10 lines above the table and the 3 below it', () => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: Array.from({length: 12}, (_, line) => ({line, cells: ['Example']})),
			rows: Array.from({length: 9}, (_, index) => [String(index), 'x'.repeat(index + 1)]),
			linesBelow: Array.from({length: 5}, () => ['Example']),
			columnCount: 2,
		});

		expect(masked.linesAbove.map(({line}) => line)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		expect(masked.rows).toEqual([
			['9', 'a'],
			['9', 'aaaaa'],
			['9', 'aaaaaaaaa'],
		]);
		expect(masked.linesBelow).toHaveLength(3);
	});

	it('masks every numeric character and drops the combining marks after a masked one, in rows and lines around them', () => {
		const masked = maskTable({
			header: null,
			headerAsWritten: false,
			linesAbove: [{line: 0, cells: ['Kontoinhaber Exam\u0301ple ①']}],
			rows: [['Huur 50m² ½ Ⅻ', 'Cafe\u0301 ٣']],
			linesBelow: [['Saldo ⅷ']],
			columnCount: 2,
		});

		expect(masked.rows).toEqual([['Aaaa 99a9 9 9', 'Aaaa 9']]);
		expect(masked.linesAbove).toEqual([{line: 0, cells: ['Aaaaaaaaaaaa Aaaaaaa 9']}]);
		expect(masked.linesBelow).toEqual([['Aaaaa 9']]);
		expect(masked.columnShapes).toEqual(['Aaaa 99a9 9 9', 'Aaaa 9']);
	});
});

describe('sampleTable', () => {
	it('finds the table below the lines above its header, and never sends the file content but its header', () => {
		const file = statementFile('any-bank/csv-debit-credit');
		const sample = sampleTable(file)!;

		expect(sample).toMatchObject({
			shape: {source: 'text', delimiter: ';', quote: '"', encoding: 'utf-8'},
			columnCount: 7,
			skipBefore: 3,
			skipAfter: 0,
			rowCount: 4,
			header: ['Buchungstag', 'Valuta', 'Auftraggeber/Empfänger', 'Verwendungszweck', 'Soll', 'Haben', 'Währung'],
		});
		expect(sample.masked.linesAbove[1]).toEqual({line: 1, cells: ['Aaaaaaaaaaa: AA99 9999 9999 9999 9999 99']});
		expect(sample.masked.rows[0]).toEqual([
			'99.99.9999',
			'99.99.9999',
			'Aaaaaaa Aaaa AaaA',
			'Aaaaaaaaaaaaa Aaaaaaa Aaaa',
			'99,99',
			'',
			'EUR',
		]);
		const sent = JSON.stringify({...sample.masked, header: null, columnShapes: null});
		for (const value of ['Example', 'Beispiel', 'Miete', '2026', '12,50', '2.500', 'DE89', '3704']) {
			expect(sent).not.toContain(value);
		}
	});

	it("never sends a short export's names as written, however often one of them repeats", () => {
		const sample = sampleTable(statementFile('gb/starling/csv-short-names'))!;

		expect(sample.masked.rows.map((row) => row[1])).toEqual(['Aaaaaa Aaaa', 'Aaa Aaaa', 'Aaa Aaaaaaa']);
		expect(JSON.stringify(sample.masked)).not.toMatch(/Corner|Gym|Jan|Example|GROCERIES|CARD/);
		expect(() => validateSampleOutput({ok: true, sample})).not.toThrow();
	});

	it('takes the line right above the first row as the header, and a line of the same width above it as a line above', () => {
		const text = [
			'Owner;Example Person;NL91ABNA0417164300',
			'Date;Amount;Currency',
			'2026-03-02;-12.50;EUR',
			'2026-03-03;-4.20;EUR',
			'',
		].join('\n');
		const sample = sampleTable(Buffer.from(text));

		expect(sample).toMatchObject({
			skipBefore: 1,
			rowsAbove: 0,
			header: ['Date', 'Amount', 'Currency'],
			rowCount: 2,
		});
		expect(sample?.masked.header).toEqual(['Date', 'Amount', 'Currency']);
		expect(sample?.masked.linesAbove).toEqual([
			{line: 0, cells: ['Aaaaa', 'Aaaaaaa Aaaaaa', 'AA99AAAA9999999999']},
		]);
		expect(JSON.stringify(sample?.masked)).not.toMatch(/Example|NL91/);
	});

	it("masks a filled line of the holder's details taken for the header, as no cell over a date column names a date", () => {
		const rows = ['05.10.2026;-12,50;EUR;Shop;Card payment;Ref', '06.10.2026;-4,20;EUR;Cafe;Coffee;Ref'];
		const holder = 'Name;Jane Roe;Street;Elm Street;City;Springfield';
		for (const text of [
			[holder, ...rows],
			['Statement', holder, ...rows],
		]) {
			const sample = sampleTable(Buffer.from([...text, ''].join('\n')))!;

			expect(sample.header).toEqual(holder.split(';'));
			expect(sample.masked.header).toEqual(['Aaaa', 'Aaaa Aaa', 'Aaaaaa', 'Aaa Aaaaaa', 'Aaaa', 'Aaaaaaaaaaa']);
			expect(JSON.stringify(toMapperInput(sample))).not.toMatch(/Jane|Roe|Elm|Springfield/);
			expect(() => validateSampleOutput({ok: true, sample})).not.toThrow();
		}
		for (const date of ['Buchungstag', 'Booking date', 'dateOp', 'Data Contabile', 'Bokföringsdag', 'Fecha']) {
			const header = `${date};Amount;Currency;Name;Text;Ref`;
			expect(sampleTable(Buffer.from([header, ...rows, ''].join('\n')))?.masked.header).toEqual(
				header.split(';'),
			);
		}
		const pending = [
			'Buchungstag;Betrag;Waehrung;Name;Text;Ref',
			'offen;-1,00;EUR;Shop;Card;Ref',
			...rows,
			...rows,
		];
		expect(sampleTable(Buffer.from([...pending, ''].join('\n')))?.masked.header).toEqual(pending[0].split(';'));
	});

	it('never takes a padded title line for the header, so its text is masked like any line above the table', () => {
		const rows = [
			'05.10.2026;-12,50;EUR;Shop;Ref;X',
			'06.10.2026;-4,20;EUR;Cafe;Ref;Y',
			'07.10.2026;-1,00;EUR;Bar;Ref;Z',
		];
		const title = 'Kontoinhaber Example Person;;;;;';
		const header = 'Datum;Betrag;Waehrung;Name;Referenz;Text';
		for (const [lines, skipBefore] of [
			[[title, ...rows], 1],
			[[header, 'Example Person;;;;;', ...rows], 2],
		] as const) {
			const sample = sampleTable(Buffer.from([...lines, ''].join('\n')))!;

			expect(sample).toMatchObject({columnCount: 6, skipBefore, rowsAbove: 0, header: null, rowCount: 3});
			expect(sample.masked.header).toBeNull();
			expect(JSON.stringify(toMapperInput(sample))).not.toMatch(/Kontoinhaber|Example|Person/);
			expect(() => validateSampleOutput({ok: true, sample})).not.toThrow();
		}
	});

	describe('with rows that run past the header', () => {
		const HEADER = 'Date;Amount;Currency;Note';
		const SPILLING = ['2026-03-02;-12.50;EUR;Example;one;two', '2026-03-03;-4.20;EUR;Example;one'];
		const sampled = (...rows: string[]) => sampleTable(Buffer.from([HEADER, ...rows, ''].join('\n')));

		it('joins their cells past the header when most rows have some, in differing numbers', () => {
			const sample = sampled(...SPILLING, '2026-03-04;-1.00;EUR;Example')!;

			expect(sample).toMatchObject({
				textSpills: true,
				columnCount: 4,
				rowCount: 3,
				header: HEADER.split(';'),
			});
			expect(sample.masked.rows.map((row) => row[3])).toEqual(['Aaaaaaa aaa aaa', 'Aaaaaaa aaa', 'Aaaaaaa']);
		});

		it.each([
			{name: 'filled in every row', last: '1.10'},
			{name: 'empty in one row', last: ''},
		])('keeps a cell every row has, $name, as a column the header does not name', ({last}) => {
			const rows = ['7.50', '3.30', last].map((cell, day) => `2026-03-0${day + 2};-12.50;EUR;Example;${cell}`);

			expect(sampled(...rows)).toMatchObject({textSpills: false, columnCount: 5});
		});

		it('finds no table when the last row is cut short', () => {
			expect(sampled(...SPILLING, '2026-03-04;-1.00')).toBeNull();
		});

		it('finds no table when a line has all its values past the header, as it could pass for the header', () => {
			const unclear = 'Date unavailable;Example Person;;123;Internal memo';

			expect(sampled(unclear, ...SPILLING, '2026-03-04;-1.00;EUR;Example')).toBeNull();
		});
	});

	it('finds no table when rows of its width follow a line of another width, which skipping would drop', () => {
		const text = [
			'Date;Amount;Currency;Note',
			'2026-03-02;-12.50;EUR;Example',
			'2026-03-03;-4.20;EUR;Example',
			'2026-03-04;-1.00;EUR;Example',
			'2026-03-05;-2.00;EUR;Example;extra',
			'2026-03-06;-3.00;EUR;Example',
			'',
		].join('\n');

		expect(sampleTable(Buffer.from(text))).toBeNull();
		const wider = [
			'Date;Amount;Currency;Note',
			'2026-03-02;-12.50;EUR;Example;Examplestad',
			'2026-03-03;-4.20;EUR;Example;Example;Examplestad',
			'2026-03-04;-1.00;EUR;Example',
			'2026-03-05;-2.00;EUR;Example',
			'2026-03-06;-3.00;EUR;Example',
			'',
		].join('\n');
		expect(sampleTable(Buffer.from(wider))).toMatchObject({skipBefore: 3, header: null, rowCount: 3, rowsAbove: 2});
		expect(
			sampleTable(
				Buffer.from(text.replace(';extra', '').replace('2026-03-06;-3.00;EUR;Example', 'Total;-22.70')),
			),
		).toMatchObject({rowCount: 4, skipAfter: 1, rowsBelow: 0});
		expect(sampleTable(statementFile('gb/starling/csv-cut-last-line'))).toMatchObject({
			rowCount: 3,
			skipAfter: 1,
			rowsBelow: 1,
		});
	});

	it('finds a table padded with delimiters, and counts no padded or summary line around it as a row', () => {
		// Postbank: pads every line to the table's 18 columns, the balance lines above and below it too.
		expect(sampleTable(statementFile('de/postbank/csv-padded'))).toMatchObject({
			columnCount: 18,
			skipBefore: 6,
			rowsAbove: 0,
			skipAfter: 1,
			rowsBelow: 0,
			rowCount: 3,
			header: expect.arrayContaining(['Buchungstag', 'Betrag', 'Währung']),
		});
		// Intesa Sanpaolo: pads empty lines too.
		expect(sampleTable(statementFile('it/intesa-sanpaolo/csv-padded'))).toMatchObject({
			skipBefore: 2,
			skipAfter: 0,
			rowCount: 3,
		});
		// Sparda-Bank: writes a line of values above a header of its own, and ends each row with a delimiter.
		expect(sampleTable(statementFile('de/sparda-bank/csv-summary-line'))).toMatchObject({
			rowsAbove: 0,
			header: ['Buchungstag', 'Wertstellungstag', 'Verwendungszweck', 'Umsatz', 'Währung'],
			rowCount: 3,
		});
		expect(sampleTable(statementFile('pl/mbank/csv-totals-cp1250'))).toMatchObject({rowsAbove: 0, rowCount: 3});
	});

	it("leaves the lines that carry on a row, the last one's too, out of the row count and the masked sample", () => {
		const file = (...lines: string[]) => Buffer.from(['Date;Amount;Currency;Branch;Text', ...lines, ''].join('\n'));
		const row = (day: string, text: string) => `2026-10-${day};-12.50;EUR;Main;${text}`;
		const sample = sampleTable(
			file(row('02', 'Transfer'), ';;;;To: Example', ';;;;Ref 10', row('05', 'Transfer'), ';;;;To: Example'),
		)!;

		expect(sample).toMatchObject({
			header: ['Date', 'Amount', 'Currency', 'Branch', 'Text'],
			continuationColumn: 4,
			rowsAbove: 0,
			skipAfter: 0,
			rowCount: 2,
		});
		expect(sample.masked.rows).toEqual([
			['9999-99-99', '-99.99', 'EUR', 'Aaaa', 'Aaaaaaaa'],
			['9999-99-99', '-99.99', 'EUR', 'Aaaa', 'Aaaaaaaa'],
		]);
		expect(sample.masked.columns[4].shapes).toEqual(['Aaaaaaaa']);
	});

	it.each([
		{
			name: 'fill different columns',
			lines: [
				'2026-10-02;-12.50;EUR;Shop',
				';;;Ref 1',
				'2026-10-05;-4.20;EUR;Cafe',
				';;Note;',
				'2026-10-06;-1.00;EUR;Bar',
			],
		},
		{
			name: 'follow a row without text in their column',
			lines: ['2026-10-02;-12.50;EUR;', ';;;Card 1', '2026-10-05;-4.20;EUR;Cafe'],
		},
		{
			name: 'stand above the first row too',
			lines: [';;;10000001', '2026-10-02;-12.50;EUR;Shop', ';;;Ref 1', '2026-10-05;-4.20;EUR;Cafe'],
		},
		{
			name: 'stand between the last row and a total',
			lines: ['2026-10-02;-12.50;EUR;Shop', ';;;Example closing line', 'Total;-12.50;;'],
		},
		{
			name: 'stand only below the last row, as a closing line does',
			lines: ['2026-10-02;-12.50;EUR;Shop', '2026-10-05;-4.20;EUR;Cafe', ';;;Example closing line'],
		},
	])('takes no line for the rest of a row when such lines $name', ({lines}) => {
		expect(
			sampleTable(Buffer.from(['Date;Amount;Currency;Text', ...lines, ''].join('\n')))?.continuationColumn,
		).toBeNull();
	});

	it.each([
		{
			name: 'carries on its text',
			last: '2026-10-05;;Transfer;-4.20;EUR;;',
			below: ';;To: Example;;;;',
			rowsBelow: 1,
		},
		{name: 'holds the only text', last: '2026-10-05;;;-4.20;EUR;;', below: ';;To: Example;;;;', rowsBelow: 1},
		{
			name: 'stands beside another',
			last: '2026-10-05;;Transfer;-4.20;EUR;;',
			below: ';Closing;Example;;;;',
			rowsBelow: 0,
		},
		{
			name: 'has a word in the date column, as a footer does',
			last: '2026-10-05;;Transfer;-4.20;EUR;;',
			below: 'Example closing line;;;;;;',
			rowsBelow: 0,
		},
	])('counts a lone text below the last row as $rowsBelow rows when it $name', ({last, below, rowsBelow}) => {
		const text = [
			'Date;Note;Text;Amount;Currency;Type;Branch',
			'2026-10-02;Example;Shop;-12.50;EUR;Card;Main',
			last,
			below,
			'',
		].join('\n');

		expect(sampleTable(Buffer.from(text))).toMatchObject({rowsBelow, skipAfter: 1, rowCount: 2});
	});

	it('counts a lone text below the last row as a row in a table whose first column holds text', () => {
		const text =
			'Text;Date;Amount;Currency\nShop;2026-10-02;-12.50;EUR\nTransfer;2026-10-05;-4.20;EUR\nTo: Example;;;\n';

		expect(sampleTable(Buffer.from(text))).toMatchObject({rowsBelow: 1, rowCount: 2});
	});

	it('reads a sparse row at either end of the table as a row, not as padding', () => {
		const sparse = (rows: string[]) =>
			Buffer.from(['Date;Amount;Description;Category;Notes;Tags', ...rows, ''].join('\n'));
		const full = ['2026-10-05;2500.00;Salary;Income;x;y', '2026-10-07;-4.20;Cafe;Food;x;y'];
		expect(sampleTable(sparse([...full, '2026-10-09;-62.10;Energy;;;']))).toMatchObject({
			skipBefore: 0,
			skipAfter: 0,
			rowCount: 3,
		});
		expect(sampleTable(sparse(['2026-10-02;-12.50;Shop;;;', ...full]))).toMatchObject({
			skipBefore: 0,
			header: expect.arrayContaining(['Date']),
			rowCount: 3,
		});
		expect(
			sampleTable(
				Buffer.from(
					'Date;Amount;Currency;Note\n2026-10-01;-1.00;EUR\n2026-10-02;-2.00;EUR;n\n2026-10-03;-3.00;EUR;n\n',
				),
			),
		).toMatchObject({rowsAbove: 1});
		expect(
			sampleTable(
				Buffer.from(
					'Date;Value date;Amount;Description\n2026-10-02;2026-10-02;-12.50;Shop\n2026-10-05;2026-10-05;2500.00;Salary\n2026-10-09;--;-62.10;Energy\n',
				),
			),
		).toMatchObject({skipAfter: 0, rowCount: 3});
		expect(
			sampleTable(
				Buffer.from(
					'Date;Amount;Reference;Description\n2026-10-02;-12.50;10000001;Shop\n2026-10-05;2500.00;10000002;Salary\n2026-10-09;-62.10;INV-77;Energy\n',
				),
			),
		).toMatchObject({skipAfter: 0, rowCount: 3});
		expect(
			sampleTable(
				Buffer.from(
					'Date;Amount;Description\n2026-10-02;-12.50;Shop\n2026-10-05;2500.00;Salary\n2026-10-10;Cafe\n',
				),
			),
		).toMatchObject({rowsBelow: 1});
		const wide = (rows: string[]) => Buffer.from(['Date;Amount;Description;A;B;C;D;E', ...rows, ''].join('\n'));
		const wideRows = ['01 Sept 2026;-4.20;Cafe;a;b;c;d;e', '02 Sept 2026;-5.20;Cafe;a;b;c;d;e'];
		expect(sampleTable(wide([...wideRows, '05 Sept 2026;-12.50;Shop;;;;;']))).toMatchObject({rowCount: 3});
		expect(sampleTable(wide(['05 Sept 2026;-12.50;Shop;;;;;', ...wideRows]))).toMatchObject({rowCount: 3});
		expect(
			sampleTable(
				Buffer.from(
					'Date;Amount;Reference;Description\n2026-10-05;-4.20;12345;Cafe\n2026-10-09;-62.10;NOTPROVIDED;Energy\n',
				),
			),
		).toMatchObject({skipAfter: 0, rowCount: 2});
		expect(sampleTable(sparse([...full, '2026-10-09;-62.10;Energy;Home;x;y', 'Saldo;2433.40;;;;']))).toMatchObject({
			skipAfter: 1,
			rowsBelow: 0,
			rowCount: 3,
		});
	});

	it('reads windows-1250 and UTF-16 text in the encoding it is written in', () => {
		expect(sampleTable(statementFile('pl/pko-bp/csv-cp1250'))?.shape).toEqual({
			source: 'text',
			delimiter: ',',
			quote: '"',
			encoding: 'windows-1250',
		});
		expect(sampleTable(statementFile('pl/mbank/csv-totals-cp1250'))?.header).toEqual([
			'#Data operacji',
			'#Opis operacji',
			'#Rachunek',
			'#Kategoria',
			'#Kwota',
			'',
		]);
		expect(sampleTable(statementFile('at/erste-at/csv-utf16'))).toMatchObject({
			shape: {source: 'text', delimiter: ';', encoding: 'utf-16le'},
			header: expect.arrayContaining(['Buchungsdatum', 'Währung']),
			rowCount: 3,
		});
		expect(sampleTable(statementFile('de/comdirect/csv-pending'))?.shape).toMatchObject({
			encoding: 'windows-1252',
		});
	});

	it('reads a comma file with quoted decimal-comma amounts with the quote that keeps them whole', () => {
		const sample = sampleTable(statementFile('any-bank/csv-headerless-direction'));

		expect(sample).toMatchObject({
			shape: {source: 'text', delimiter: ',', quote: '"'},
			columnCount: 6,
			header: null,
		});
		expect(sample?.masked.rows[0].slice(0, 4)).toEqual(['99999999', 'AA99AAAA9999999999', 'Af', '99,99']);
		expect(JSON.stringify(sample?.masked)).not.toContain('\\"');
	});

	it('masks every numeric character in the column shapes, so a superscript in any row cannot stop the sample', () => {
		const lines = statementFile('any-bank/csv-headerless-direction').toString('utf8').split('\r\n');
		lines[3] = lines[3].replace(/,[^,]*$/, ',Huur 50m²');
		const sample = sampleTable(Buffer.from(lines.join('\r\n')));

		expect(sample?.masked.columns[5].shapes).toContain('Aaaa 99a9');
		expect(() => validateSampleOutput({ok: true, sample})).not.toThrow();
	});

	it('keeps the double quote for a file whose cells start with an apostrophe, as Dutch names do', () => {
		const text = [
			'2026-03-02,"\'t Hoekje","\'s-Hertogenbosch","-12,50"',
			'2026-03-03,"\'t Winkeltje","\'s-Gravenhage","-4,20"',
			'2026-03-04,"Example Shop","Example City","-1,00"',
			'',
		].join('\n');

		expect(sampleTable(Buffer.from(text))).toMatchObject({
			shape: {delimiter: ',', quote: '"'},
			columnCount: 4,
			rowCount: 3,
		});
	});

	it('finds a table without a header, and a workbook', () => {
		expect(sampleTable(statementFile('any-bank/csv-headerless'))).toMatchObject({
			columnCount: 4,
			header: null,
			rowCount: 4,
			skipBefore: 0,
			examples: [{text: '2026-03-02'}, {text: '-12.50'}, {text: 'EUR'}, {text: 'Example Shop'}],
		});
		const workbook = createWorkbook([
			['Example statement'],
			['Date', 'Details', 'Amount'],
			[46083, 'Example Shop', -12.5],
			[46084, 'Example Employer', 2500],
		]);
		expect(sampleTable(workbook)).toMatchObject({
			shape: {source: 'xlsx'},
			columnCount: 3,
			skipBefore: 1,
			header: ['Date', 'Details', 'Amount'],
			rowCount: 2,
			examples: [{text: '46083'}, {text: 'Example Shop'}, {text: '-12.5'}],
			masked: {
				rows: [
					['99999', 'Aaaaaaa Aaaa', '-99.9'],
					['99999', 'Aaaaaaa Aaaaaaaa', '9999'],
				],
			},
		});
	});

	it('finds the table of a web page below its account lines, with every account detail masked', () => {
		const sample = sampleTable(statementFile('es/openbank/html-table'))!;

		expect(sample).toMatchObject({
			shape: {source: 'xlsx'},
			columnCount: 10,
			skipBefore: 7,
			rowsAbove: 0,
			skipAfter: 0,
			rowsBelow: 0,
			header: ['', 'Fecha Operación', '', 'Fecha Valor', '', 'Concepto', '', 'Importe', '', 'Saldo'],
			rowCount: 6,
		});
		expect(sample.masked.linesAbove.map(({cells}) => cells)).toEqual([
			['', 'Aaaaaaaa - Aaaaaaaaaaa'],
			['', '', '', '', '', '', '', '', '', 'Aaaaa aa aaaaaaa'],
			['', 'Aaaaaa aa aaaaaa', '', '9999 9999 99 9999999999'],
			['', 'Aaaaaaaaaaa:', '', 'Aaaaaa Aaaaaaa'],
			['', 'Aaaaaaa:', '', 'Aaaaaaa Aaaaaaa'],
			['', 'Aaaaa:', '', '9.999,99 AAA'],
			['', 'Aaaaa aa aaaaaaaaaaa'],
		]);
		expect(sample.masked.rows[0].join('|')).toBe(
			'|99/99/9999||99/99/9999||Aaaaaaaaaa Aaaaaa Aaaaaaa||99,99||9.999,99',
		);
	});

	it.each([
		{name: 'one line', file: Buffer.from('Date,Amount\n')},
		{name: 'text without columns', file: Buffer.from('Example notes\nmore notes\n')},
		{name: 'binary data', file: Buffer.from([0x00, 0x01, 0x2c, 0x0a, 0x00, 0x2c, 0x0a])},
	])('finds no table in $name', ({file}) => {
		expect(sampleTable(file)).toBeNull();
	});

	it('refuses a workbook it cannot read as its import does', () => {
		const sheet = 'xl/worksheets/sheet1.xml';
		const unreadable = createZip(
			readZipEntries(createWorkbook([['Date', 'Amount']])).map((entry) =>
				entry.name === sheet ? {name: sheet, content: '<worksheet><sheetData><row>'} : entry,
			),
		);

		expect(() => parseFile(unreadable)).toThrow(new ParseRefusal('parse_failed'));
		expect(() => sampleTable(unreadable)).toThrow(new ParseRefusal('parse_failed'));
	});

	describe('for a file without a closing line, cut inside its last row', () => {
		const outcomeOf = (text: string) => {
			const sample = sampleTable(Buffer.from(text));
			if (!sample || sample.rowsBelow > 0 || sample.endsInCutRow) return 'refused';
			if (sample.skipAfter === 0) return 'row';
			return sample.endsWithLineBreak ? 'unnoticed' : 'message';
		};
		const outcomes = (rows: readonly string[], lastRow: string) =>
			Array.from(lastRow.slice(1), (_, index) => lastRow.slice(0, index + 1)).reduce<Record<string, string[]>>(
				(found, cut) => {
					const outcome = outcomeOf([...rows, cut].join('\n'));
					return {...found, [outcome]: [...(found[outcome] ?? []), cut]};
				},
				{},
			);

		it('finds a cut row wherever the line left out holds a date or its start', () => {
			const {row: _row, ...leftOut} = outcomes(
				['Date;Text;Amount', '02/03/2026;Example Shop;-12.50', '03/03/2026;Example Cafe;-4.10'],
				'04/03/2026;Example Market;-10.00',
			);

			expect(Object.keys(leftOut)).toEqual(['refused']);
			expect(leftOut.refused).toEqual(expect.arrayContaining(['0', '04/03/', '04/03/2026', '04/03/2026;Exa']));
		});

		it('tells a line left out that ends before its date from a cut date, and that no line break follows it', () => {
			const {row: _row, ...leftOut} = outcomes(
				['Text;Date;Amount', 'Example Shop;02/03/2026;-12.50', 'Example Cafe;03/03/2026;-4.10'],
				'Shop;04/03/2026;-10.00',
			);

			expect(leftOut).toEqual({
				message: ['S', 'Sh', 'Sho', 'Shop', 'Shop;'],
				refused: [
					'0',
					'04',
					'04/',
					'04/0',
					'04/03',
					'04/03/',
					'04/03/2',
					'04/03/20',
					'04/03/202',
					'04/03/2026',
				].map((date) => `Shop;${date}`),
			});
		});

		it.each([
			{name: 'stops at the start of a date', closing: ['3']},
			{
				name: 'holds a date below another closing line',
				closing: ['Total;-16.60', '31/03/2026;End of statement;'],
			},
		])('finds no cut row in a last line that $name once a line break follows it', ({closing}) => {
			const text = ['Date;Text;Amount', '02/03/2026;Shop;-12.50', '03/03/2026;Cafe;-4.10', ...closing].join('\n');
			const leftOut = {skipAfter: closing.length, rowsBelow: 0};

			expect(sampleTable(Buffer.from(text))).toMatchObject({...leftOut, endsInCutRow: true});
			expect(sampleTable(Buffer.from(`${text}\n`))).toMatchObject({...leftOut, endsInCutRow: false});
		});

		it('says whether a line break follows the last line of a text file, and nothing of a workbook', () => {
			const table = 'Date;Text;Amount\n02/03/2026;Shop;-12.50\n03/03/2026;Cafe;-4.10\nTotal;;-16.60';
			const workbook = createWorkbook([
				['Date', 'Amount'],
				['2026-10-02', -12.5],
				['2026-10-05', -4.2],
				['Total', -16.7],
			]);

			expect(sampleTable(Buffer.from(table))).toMatchObject({endsWithLineBreak: false, endsInCutRow: false});
			for (const lineBreak of ['\n', '\r\n', '\r']) {
				expect(sampleTable(Buffer.from(`${table}${lineBreak}`))).toMatchObject({endsWithLineBreak: true});
			}
			expect(sampleTable(workbook)).toMatchObject({skipAfter: 1, endsWithLineBreak: null, endsInCutRow: false});
		});
	});
});
