import {createWorkbook} from '../../../../../../test/fixtures/statement-file.fixture';
import {sampleTable} from './table-sample';

const examplesOf = (bytes: Buffer) => sampleTable(bytes)!.examples;
const textsOf = (bytes: Buffer) => examplesOf(bytes).map((example) => example?.text ?? null);

describe('sampleTable', () => {
	it("gives each column's first filled cell as written, on one line and cut at 60 characters, or nothing for an empty column", () => {
		const long = `Example ${'transfer '.repeat(9)}`;
		const file = [
			'Date,Name,Note,Amount',
			'02/03/2026,,,-1.00',
			`03/03/2026,"Example\n Shop ",,2.00`,
			`04/03/2026,${long},,3.00`,
			'',
		];
		expect(textsOf(Buffer.from(file.join('\n')))).toEqual(['02/03/2026', 'Example Shop', null, '-1.00']);

		const cut = textsOf(Buffer.from([file[0], file[3], file[1], ''].join('\n')))[1]!;
		expect(cut).toBe(`${long.slice(0, 59)}…`);
		expect(cut).toHaveLength(60);
	});
	it('reads each example in every date format that fits it, with a time and a closing dot too', () => {
		const file = [
			'Date,Settled,Name,Amount',
			'02/03/2026,2026.10.05. 14:32:10,Example Shop,-1.00',
			'03/03/2026,2026.10.06. 09:00:00,Example Cafe,2.00',
			'',
		];

		expect(examplesOf(Buffer.from(file.join('\n'))).map((example) => example!.readAs)).toEqual([
			{'DD/MM/YYYY': '2026-03-02', 'MM/DD/YYYY': '2026-02-03'},
			{'YYYY.MM.DD': '2026-10-05'},
			{},
			{},
		]);
	});

	it("names a workbook's column of day counts by its heading, and never an amount that is the same number", () => {
		const workbook = createWorkbook([
			['Date', 'Value date', 'Details', 'Amount'],
			[46083, 46084, 'Example Shop', 46083],
			[46084, 46085, 'Example Employer', 2500],
		]);

		expect(examplesOf(workbook)).toEqual([
			expect.objectContaining({text: '46083', isDayCount: true}),
			expect.objectContaining({text: '46084', isDayCount: true}),
			expect.objectContaining({text: 'Example Shop', isDayCount: false}),
			expect.objectContaining({text: '46083', isDayCount: false}),
		]);
		expect(examplesOf(workbook)[1]!.readAs['DD/MM/YYYY']).toBe('2026-03-03');
	});

	it('reads a workbook cell by its type: a number in any notation is a day count, and text of the same digits is no date', () => {
		const withDate = (date: string | {number: string}) =>
			createWorkbook([
				['Date', 'Details', 'Amount'],
				[date, 'Example Shop', -12.5],
				[date, 'Example Cafe', -4.2],
			]);

		expect(examplesOf(withDate({number: '4.6083E4'}))[0]).toMatchObject({
			isDayCount: true,
			readAs: {'YYYY-MM-DD': '2026-03-02'},
		});
		expect(examplesOf(withDate('46083'))[0]).toEqual({text: '46083', readAs: {}, isDayCount: false});
	});

	it('takes its examples from a row that counts, and from a pending one only for a column no other row fills', () => {
		const file = [
			'Date,Status,Note,Name,Amount',
			'99/99/2026,Pending,held,Example Hotel,-90.00',
			'02/03/2026,Booked,,Example Shop,-1.00',
			'03/03/2026,Booked,,Example Cafe,2.00',
			'',
		];
		expect(textsOf(Buffer.from(file.join('\n')))).toEqual([
			'02/03/2026',
			'Booked',
			'held',
			'Example Shop',
			'-1.00',
		]);
	});
});
