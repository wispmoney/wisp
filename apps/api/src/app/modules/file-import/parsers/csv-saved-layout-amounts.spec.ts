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
import {CsvLayout} from './csv-layout';
import {readCsvLayout} from './csv-layout-reader';

const FIXTURE_FILES = new Map([
	[DEBIT_CREDIT, 'debit-credit-synthetic.csv'],
	[BALANCE, 'balance-synthetic.csv'],
	[HEADERLESS, 'headerless-synthetic.csv'],
]);

describe("an owner's saved layouts", () => {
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
});
