import {lines, propose} from '../../../../../test/fixtures/proposed-layout.fixture';
import {createWorkbook} from '../../../../../test/fixtures/statement-file.fixture';
import {statementFile} from '../../../../../test/utils/import-files';
import {parseFile} from '../parsers/parse-file';
import {sampleTable} from '../parsers/tables/table-sample';
import {LayoutAnswer} from './mapper/layout-mapper.contract';

describe('buildLayout', () => {
	describe('with a card statement workbook: day numbers for dates, positive purchases and a total row', () => {
		const HEADER = ['Datum', 'Bokfört', 'Specifikation', 'Ort', 'Valuta', 'Utl.belopp/moms', 'Belopp'];
		const answer: Partial<LayoutAnswer> = {
			amount: {kind: 'positiveOut', column: 6},
			description: [2],
		};
		const row = (bookingDate: string, amount: string, description: string) => ({
			bookingDate,
			valueDate: null,
			transactionDate: null,
			amount,
			creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
			currency: 'EUR',
			balanceAfter: null,
			bankReference: null,
			counterpartyName: null,
			counterpartyIban: null,
			remittanceInformation: null,
			description,
			bankTransactionCode: null,
			bankTransactionSubCode: null,
			referenceNumber: null,
		});

		it('reads every field of the rows above the total, a purchase as money out and a refund as money in', () => {
			const file = statementFile('se/sj-prio/xlsx-total-row');
			const proposed = propose(file, {...answer, bookingDate: 1, transactionDate: 0});
			const rows = [
				row('2026-10-02', '-125.50', 'Example Grocer'),
				row('2026-10-05', '48.30', 'Example Refund'),
				row('2026-10-09', '-310.00', 'Example Shop'),
			];

			expect(proposed.layout.skipAfter).toBe(1);
			expect(proposed.mapping).toMatchObject({amount: 'positiveOut', direction: null});
			expect(proposed.mapping.columns.filter(({field}) => /date/i.test(field))).toEqual([
				{field: 'date', column: 1, header: 'Datum'},
				{field: 'settlementDate', column: 2, header: 'Bokfört'},
			]);
			expect(proposed.rows).toEqual(rows);
			expect(parseFile(file, [proposed.layout]).statements.map((statement) => statement.rows)).toEqual([rows]);
		});

		describe('whose settlement dates have no year', () => {
			const booked = {...answer, bookingDate: 1, transactionDate: 0};
			const file = (...settled: (string | null)[]) =>
				createWorkbook([
					HEADER,
					...settled.map((date, index) => [
						46297 + index,
						date,
						'Example Shop',
						'Exampleville',
						null,
						0,
						12.5,
					]),
					['Totalt belopp', null, null, null, null, null, 12.5],
				]);

			it('skips a row not settled yet, when proposing the layout and through the saved one', () => {
				const rows = [row('2026-10-02', '-12.50', 'Example Shop'), row('2026-10-04', '-12.50', 'Example Shop')];
				const pending = file('10-03', 'pending', '10-06');

				expect(propose(pending, booked).rows).toEqual(rows);
				const [statement] = parseFile(pending, [propose(file('10-03'), booked).layout]).statements;
				expect(statement).toMatchObject({rows, entriesSkipped: 1});
			});

			it.each([
				{name: 'a blank', date: null},
				{name: 'another word', date: 'Example'},
			])('refuses a file with $name for one, when proposing the layout and through the saved one', ({date}) => {
				const unsettled = file('10-03', date, '10-06');

				expect(() => propose(unsettled, booked)).toThrow('layout_not_recognized');
				expect(() => parseFile(unsettled, [propose(file('10-03'), booked).layout])).toThrow(
					'layout_not_recognized',
				);
			});
		});

		it('reads the rows above a total row that adds up two columns', () => {
			const file = createWorkbook([
				HEADER,
				[46297, '10-03', 'Example Grocer', 'Exampleville', null, 0, 125.5],
				['Totalt belopp', null, null, null, null, 4.2, 125.5],
			]);

			expect(propose(file, answer).rows).toEqual([row('2026-10-02', '-125.50', 'Example Grocer')]);
		});

		it.each([
			{name: 'written whole', last: [46300, '10-06', 'Example Cafe', 'Exampleville', null, 0, 48.3]},
			{name: 'cut short', last: [46300, null, 'Example Cafe']},
		])('refuses a file through its saved layout when it ends in a transaction $name, not a total', ({last}) => {
			const {layout} = propose(statementFile('se/sj-prio/xlsx-total-row'), answer);
			const file = createWorkbook([
				...Array.from({length: layout.skipBefore!}, () => ['Example']),
				HEADER,
				[46297, '10-03', 'Example Grocer', 'Exampleville', null, 0, 125.5],
				last,
			]);

			expect(() => parseFile(file, [layout])).toThrow('layout_not_mappable');
		});

		it.each([
			{
				name: 'a word under a heading that names no date',
				rows: [
					['Datum', 'Referens', 'Belopp'],
					['2026-10-02', 46297, 125.5],
					['2026-10-05', 'Example', 48.3],
				],
			},
			{
				name: 'a word under a heading that reads like a date',
				rows: [
					['Datum', 'Booking reference', 'Belopp'],
					[46297, 51001, 125.5],
					[46300, 'Example', 48.3],
				],
			},
			{
				name: 'a pending row above it',
				rows: [
					['Datum', 'Booking reference', 'Belopp'],
					[46297, 51001, 125.5],
					['pending', 51002, 20],
					[46300, 'Example', 48.3],
				],
			},
		])('counts a last row with $name as a row', ({rows}) => {
			expect(sampleTable(createWorkbook(rows))).toMatchObject({skipAfter: 0, rowCount: rows.length - 1});
		});

		it('offers no reading that skips a last row with a booking date under a heading that names none', () => {
			const file = createWorkbook([
				['Trans.', 'Booking reference', 'Belopp'],
				[46297, 51001, 125.5],
				[46300, 'Example', 48.3],
			]);

			expect(() => propose(file, {amount: {kind: 'positiveOut', column: 2}, description: [1]})).toThrow(
				'layout_not_mappable',
			);
		});

		it('reads the rows above a total that is a whole five-digit number', () => {
			const file = createWorkbook([
				['Datum', 'Specifikation', 'Belopp'],
				[46297, 'Example Shop', 25000],
				['Totalt belopp', null, 25000],
			]);

			expect(propose(file, {amount: {kind: 'positiveOut', column: 2}, description: [1]}).rows).toEqual([
				row('2026-10-02', '-25000.00', 'Example Shop'),
			]);
		});

		it('refuses a file that ends in a transaction through a layout that skips a total, whatever its other cells hold', () => {
			const heading = ['Booking date', 'Booking reference', 'Amount'];
			const first = [46297, '2026-10-02', 125.5];
			const {layout} = propose(createWorkbook([heading, first, ['Total', null, 125.5]]), {
				amount: {kind: 'positiveOut', column: 2},
				description: [1],
			});

			expect(() => parseFile(createWorkbook([heading, first, [46300, 'ABC', 48.3]]), [layout])).toThrow(
				'layout_not_mappable',
			);
		});

		it('refuses a file with a transaction above its header through a layout that skips a title there', () => {
			const table = [
				['Trans.', 'Booking reference', 'Amount'],
				[46297, 51001, -12.5],
			];
			const {layout} = propose(createWorkbook([['Example statement'], ...table]), {
				amount: {kind: 'signed', column: 2},
				description: [1],
			});

			expect(parseFile(createWorkbook([['Example statement'], ...table]), [layout]).statements).toHaveLength(1);
			expect(() => parseFile(createWorkbook([[46296, 'ABC', -48.3], ...table]), [layout])).toThrow(
				'layout_not_mappable',
			);
		});

		it('reads the booked rows above a total when a pending row says so in the date column', () => {
			const file = createWorkbook([
				['Datum', 'Specifikation', 'Belopp'],
				[46297, 'Example Grocer', 125.5],
				['pending', 'Example Cafe', 48.3],
				['Totalt belopp', null, 125.5],
			]);

			expect(
				propose(file, {
					amount: {kind: 'positiveOut', column: 2},
					description: [1],
					pending: 0,
				}).rows,
			).toEqual([row('2026-10-02', '-125.50', 'Example Grocer')]);
		});

		it('refuses a file that ends in a lone date in its last column through a layout that skips a total', () => {
			const rows = [
				['Specifikation', 'Belopp', 'Datum'],
				['Example Grocer', 125.5, 46297],
			];
			const {layout} = propose(createWorkbook([...rows, [null, 125.5, 'Totalt']]), {
				amount: {kind: 'positiveOut', column: 1},
				bookingDate: 2,
				description: [0],
			});

			expect(() => parseFile(createWorkbook([...rows, [null, null, 46300]]), [layout])).toThrow(
				'layout_not_mappable',
			);
		});

		it('takes a total that names the end of its period for no row where dates are written as text', () => {
			const file = createWorkbook([
				['Booking date', 'Value date', 'Amount'],
				['2026-10-02', '2026-10-03', -12.5],
				['Period total', '2026-10-31', -12.5],
			]);

			expect(sampleTable(file)).toMatchObject({skipAfter: 1, rowsBelow: 0, rowCount: 1});
		});
	});

	describe('with text that spills into cells past the header', () => {
		const answer: Partial<LayoutAnswer> = {
			dateFormat: 'YYYY-MM-DD',
			bookingDate: 2,
			valueDate: 3,
			amount: {kind: 'signed', column: 7},
			decimalMark: ',',
			thousandsSeparator: '.',
			currency: {column: 6},
			description: [8, 9],
		};
		const file = statementFile('at/livebank/csv-spilling-text');

		it('reads every field of its rows, the spilled text joined, when proposing the layout and through the saved one', () => {
			const row = (bookingDate: string, valueDate: string, amount: string, description: string) => ({
				bookingDate,
				valueDate,
				transactionDate: null,
				amount,
				creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
				currency: 'EUR',
				balanceAfter: null,
				bankReference: null,
				counterpartyName: null,
				counterpartyIban: null,
				remittanceInformation: null,
				description,
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				referenceNumber: null,
			});
			const rows = [
				row('2026-10-09', '2026-10-09', '150.00', 'Datenträger-Umsatz Example Person REF: EXAMPLE0001'),
				row(
					'2026-10-07',
					'2026-10-08',
					'0.00',
					'Verständigung Example notice Bonuszins 0,60 % ab 01.10.2026 Basiszins 0,50 % unverändert. Gesamtzinssatz 1,10 % Details: example.com',
				),
				row('2026-10-05', '2026-10-05', '-1100.00', 'Internetauftrag Example rent'),
				row(
					'2026-10-02',
					'2026-10-02',
					'5000.00',
					'Datenträger-Umsatz Example Employer Example salary REF: EXAMPLE0002',
				),
			];
			const proposed = propose(file, answer);

			expect(proposed.rows).toEqual(rows);
			expect(parseFile(file, [proposed.layout]).statements.map((statement) => statement.rows)).toEqual([rows]);
		});

		it.each([
			{
				name: 'a balance line whose name is followed by more text',
				row: '00000000;1;2026-10-01;;;"";EUR;85,00;"Example";"Closing balance";"Example note"',
			},
			{
				name: 'a row an unquoted delimiter shifts, its amount in a text column',
				row: '00000000;1;2026-10-01;2026-10-01;;"";EUR;45;-19,50;"Example";"Example Shop"',
			},
			{
				name: 'such a row whose amount is a whole number',
				row: '00000000;1;2026-10-01;2026-10-01;;"";EUR;45;19;"Example";"Example Shop"',
			},
			{
				name: 'a row two unquoted delimiters shift, its amount in the last column',
				row: '00000000;1;2026-10-01;2026-10-01;;"";EUR;45;Example;(19);"Example";"Example Shop"',
			},
			{
				name: 'such a row whose whole amount writes its currency',
				row: '00000000;1;2026-10-01;2026-10-01;;"";EUR;45;Example;19 EUR;"Example";"Example Shop"',
			},
			{
				name: 'such a row that ends in an empty cell',
				row: '00000000;1;2026-10-01;2026-10-01;;"";EUR;45;-19,50;"Example";',
			},
		])('refuses a file with $name through the saved layout', ({row}) => {
			const {layout} = propose(file, {...answer, description: [9]});
			const later = Buffer.concat([file, Buffer.from(`${row}\r\n`)]);

			expect(() => parseFile(later, [layout])).toThrow('layout_not_recognized');
		});

		it.each([
			{name: 'one delimiter into the last column', between: [], shifted: 'A3;45;19;Example'},
			{name: 'two delimiters past the last column', between: [], shifted: 'A3;45;Example;19;Example'},
			{
				name: 'two delimiters into the last column',
				between: ['Art'],
				shifted: 'A3;45;Example;19;Art;Example',
			},
			{
				name: 'two delimiters into a column between the amount and the last one',
				between: ['Ort', 'Art'],
				shifted: 'A3;45;Example;19;Ort;Art;Example',
			},
		])('refuses a whole amount shifted by $name', ({between, shifted}) => {
			const row = (...cells: string[]) => cells.join(';');
			const rows = lines(
				row('Datum', 'Waehrung', 'Referenz', 'Betrag', ...between, 'Text'),
				row('2026-10-02', 'EUR', 'A1', '-12,50', ...between, 'Example', 'Shop'),
				row('2026-10-03', 'EUR', 'A2', '-4,20', ...between, 'Example', 'Cafe', '12345'),
			);
			const {layout} = propose(Buffer.from(rows), {
				...answer,
				bookingDate: 0,
				valueDate: null,
				amount: {kind: 'signed', column: 3},
				currency: {column: 1},
				description: [4 + between.length],
			});
			const later = Buffer.from(`${rows}2026-10-04;EUR;${shifted}\n`);

			expect(() => parseFile(later, [layout])).toThrow('layout_not_recognized');
		});

		it('refuses a file with money out and money in columns, where a stray delimiter would turn one into the other', () => {
			const rows = lines(
				'Datum;Waehrung;Referenz;Soll;Haben;Text',
				'2026-10-02;EUR;A1;12,50;;Example;Shop',
				'2026-10-03;EUR;A2;4,20;;Example;Cafe;Note',
				'2026-10-04;EUR;A3;;19,00;Example;Shop',
			);

			expect(() =>
				propose(Buffer.from(rows), {
					...answer,
					bookingDate: 0,
					valueDate: null,
					amount: {kind: 'debitCredit', moneyOutColumn: 3, moneyInColumn: 4},
					currency: {column: 1},
					description: [5],
				}),
			).toThrow('layout_not_recognized');
		});

		it('refuses the file when the last column is no description', () => {
			expect(() => propose(file, {...answer, description: [8]})).toThrow('layout_not_recognized');
		});

		it('finds no table in a comma separated file, where an amount with an unquoted decimal comma makes a row wider too', () => {
			const commas = Buffer.from(
				lines(
					'Datum,Betrag,Name,Text',
					'2026-10-02,-12,50,Shop,Note',
					'2026-10-05,-4,Cafe,Note',
					'2026-10-06,-7,10,Cafe,Note',
				),
			);

			expect(sampleTable(commas)).toBeNull();
		});
	});

	describe('with the opening and closing balance as the first and last line of the table', () => {
		const answer: Partial<LayoutAnswer> = {
			dateFormat: 'DD/MM/YY',
			valueDate: 1,
			amount: {kind: 'debitCredit', moneyOutColumn: 2, moneyInColumn: 3},
			decimalMark: ',',
			thousandsSeparator: '.',
			currency: {code: 'EUR'},
			description: [4],
		};
		const file = statementFile('it/bancoposta/csv-balance-lines');

		it('proposes the rows between them', () => {
			const proposed = propose(file, answer);

			expect(
				proposed.rows?.map(({bookingDate, valueDate, amount, description}) => [
					bookingDate,
					valueDate,
					amount,
					description,
				]),
			).toEqual([
				['2026-10-02', '2026-10-02', '-12.50', 'PAGAMENTO EXAMPLE SHOP'],
				['2026-10-05', '2026-10-05', '2500.00', 'BONIFICO A VOSTRO FAVORE EXAMPLE EMPLOYER'],
				['2026-10-09', '2026-10-09', '-62.10', 'SALDO FATTURA EXAMPLE ENERGY'],
			]);
		});

		it('proposes the same rows when a balance line has a stray `|`, as in the public sample', () => {
			const stray = file
				.toString('utf8')
				.replace('1.240,50;', '1.240,50|;')
				.replace('SALDO FINALE', '|SALDO FINALE');

			expect(propose(Buffer.from(stray), answer).rows).toEqual(propose(file, answer).rows);
		});

		it('reads every field of those rows through the saved layout', () => {
			const commonFields = {
				transactionDate: null,
				balanceAfter: null,
				bankReference: null,
				counterpartyName: null,
				counterpartyIban: null,
				remittanceInformation: null,
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				referenceNumber: null,
				currency: 'EUR',
			};
			const row = (date: string, amount: string, creditDebitIndicator: string, description: string) => ({
				...commonFields,
				bookingDate: date,
				valueDate: date,
				amount,
				creditDebitIndicator,
				description,
			});

			expect(parseFile(file, [propose(file, answer).layout]).statements.map(({rows}) => rows)).toEqual([
				[
					row('2026-10-02', '-12.50', 'DBIT', 'PAGAMENTO EXAMPLE SHOP'),
					row('2026-10-05', '2500.00', 'CRDT', 'BONIFICO A VOSTRO FAVORE EXAMPLE EMPLOYER'),
					row('2026-10-09', '-62.10', 'DBIT', 'SALDO FATTURA EXAMPLE ENERGY'),
				],
			]);
		});
	});
});
