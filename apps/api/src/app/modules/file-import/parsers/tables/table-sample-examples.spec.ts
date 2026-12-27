import {sampleTable} from './table-sample';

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
		expect(sampleTable(Buffer.from(file.join('\n')))!.examples).toEqual([
			'02/03/2026',
			'Example Shop',
			null,
			'-1.00',
		]);

		const cut = sampleTable(Buffer.from([file[0], file[3], file[1], ''].join('\n')))!.examples[1]!;
		expect(cut).toBe(`${long.slice(0, 59)}…`);
		expect(cut).toHaveLength(60);
	});
});
