import {createWorkbook, createZip} from '../../../../../../test/fixtures/statement-file.fixture';
import {ParseRefusal} from '../parse-result';
import {MAX_LAYOUT_COLUMNS} from '../tables/csv-layout';
import {isXlsx, readFirstSheet} from './xlsx';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function workbook(sheetData: string, strings?: string[], prefix = ''): Buffer {
	const sharedStrings = strings
		? `<Relationship Id="rId2" Type="${RELATIONSHIPS}/sharedStrings" Target="sharedStrings.xml"/>`
		: '';
	return createZip([
		{
			name: 'xl/workbook.xml',
			content: `<workbook xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		},
		{
			name: 'xl/_rels/workbook.xml.rels',
			content:
				'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
				`<Relationship Id="rId1" Type="${RELATIONSHIPS}/worksheet" Target="worksheets/sheet1.xml"/>${sharedStrings}` +
				'</Relationships>',
		},
		{
			name: 'xl/worksheets/sheet1.xml',
			content: prefix
				? `<${prefix}:worksheet xmlns:${prefix}="${MAIN}"><${prefix}:sheetData>${sheetData}</${prefix}:sheetData></${prefix}:worksheet>`
				: `<worksheet xmlns="${MAIN}"><sheetData>${sheetData}</sheetData></worksheet>`,
		},
		...(strings
			? [
					{
						name: 'xl/sharedStrings.xml',
						content: `<sst xmlns="${MAIN}">${strings.map((text) => `<si>${text}</si>`).join('')}</sst>`,
					},
				]
			: []),
	]);
}

function columnLetters(index: number): string {
	let letters = '';
	for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
		letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
	}
	return letters;
}

describe('readFirstSheet', () => {
	it('recognises a workbook by its workbook part', () => {
		expect(isXlsx(createWorkbook([['Date']]))).toBe(true);
		expect(isXlsx(createZip([{name: 'statement.xml', content: '<Document/>'}]))).toBe(false);
	});

	it('reads shared, rich, inline and plain strings and numbers, padding skipped columns and leaving out empty rows', () => {
		const sheet =
			'<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
			'<row r="2"><c r="A2" t="s"/><c r="B2"><v></v></c></row>' +
			'<row r="3"><c r="A3" t="inlineStr"><is><t>Example Shop</t></is></c><c r="B3"><v>-12.5</v></c>' +
			'<c r="C3" t="str"><v>EUR</v></c></row>';

		expect(
			readFirstSheet(workbook(sheet, ['<t>Date</t>', '<r><t>Curr</t></r><r><t>ency</t></r><rPh><t>x</t></rPh>'])),
		).toEqual({
			rows: [
				[{type: 'string', value: 'Date'}, null, {type: 'string', value: 'Currency'}],
				[
					{type: 'string', value: 'Example Shop'},
					{type: 'number', value: '-12.5'},
					{type: 'string', value: 'EUR'},
				],
			],
			dateSystem: '1900',
		});
	});

	it.each([
		{name: 'without', prefix: ''},
		{name: 'with', prefix: 'x'},
	])('reads every row of a long sheet in order, $name a namespace prefix', ({prefix}) => {
		const element = (name: string) => (prefix ? `${prefix}:${name}` : name);
		const sheet = Array.from(
			{length: 2500},
			(_, row) =>
				`<${element('row')} r="${row + 1}"><${element('c')} r="A${row + 1}"><${element('v')}>${row}</${element('v')}></${element('c')}></${element('row')}>`,
		).join('');

		const {rows} = readFirstSheet(workbook(sheet, undefined, prefix));

		expect(rows.map(([cell]) => cell?.value)).toEqual(Array.from({length: 2500}, (_, row) => String(row)));
	});

	it('reads a long sheet whose text sections hold a row end tag', () => {
		const sheet = Array.from(
			{length: 2500},
			(_, row) =>
				`<row r="${row + 1}"><c r="A${row + 1}" t="inlineStr"><is><t><![CDATA[${row}</row>]]></t></is></c>` +
				`<!-- </row> --></row>`,
		).join('');

		const {rows} = readFirstSheet(workbook(sheet));

		expect(rows.map(([cell]) => cell?.value)).toEqual(Array.from({length: 2500}, (_, row) => `${row}</row>`));
	});

	it('places cells without a reference after the cell before them', () => {
		expect(readFirstSheet(workbook('<row><c r="B1"><v>1</v></c><c><v>2</v></c></row>')).rows).toEqual([
			[null, {type: 'number', value: '1'}, {type: 'number', value: '2'}],
		]);
	});

	it(`reads a cell in the last of ${MAX_LAYOUT_COLUMNS} columns, refuses a value beyond it and skips an empty cell there`, () => {
		const last = columnLetters(MAX_LAYOUT_COLUMNS - 1);
		const beyond = columnLetters(MAX_LAYOUT_COLUMNS);

		expect(readFirstSheet(workbook(`<row><c r="${last}1"><v>1</v></c></row>`)).rows[0]).toHaveLength(
			MAX_LAYOUT_COLUMNS,
		);
		expect(() => readFirstSheet(workbook(`<row><c r="${beyond}1"><v>1</v></c></row>`))).toThrow(
			new ParseRefusal('parse_failed'),
		);
		expect(readFirstSheet(workbook(`<row><c r="A1"><v>1</v></c><c r="${beyond}1" s="3"/></row>`)).rows).toEqual([
			[{type: 'number', value: '1'}],
		]);
		expect(() => readFirstSheet(workbook('<row><c r="XFD1"><v>1</v></c></row>'))).toThrow(
			new ParseRefusal('parse_failed'),
		);
	});

	it.each([
		['a formula', '<row><c r="A1"><f>1+1</f><v>2</v></c></row>'],
		['cells out of order', '<row><c r="B1"><v>1</v></c><c r="A1"><v>2</v></c></row>'],
		['a boolean cell', '<row><c r="A1" t="b"><v>1</v></c></row>'],
		['a shared string the table does not hold', '<row><c r="A1" t="s"><v>5</v></c></row>'],
	])('refuses a sheet with %s', (_, sheet) => {
		expect(() => readFirstSheet(workbook(sheet, ['<t>Date</t>']))).toThrow(new ParseRefusal('parse_failed'));
	});

	it('refuses a shared string cell when the workbook has no shared strings table', () => {
		expect(() => readFirstSheet(workbook('<row><c r="A1" t="s"><v>0</v></c></row>'))).toThrow(
			new ParseRefusal('parse_failed'),
		);
	});

	it('refuses a workbook that names no sheet', () => {
		const missing = createZip([
			{name: 'xl/workbook.xml', content: `<workbook xmlns="${MAIN}"/>`},
			{name: 'xl/_rels/workbook.xml.rels', content: '<Relationships/>'},
		]);

		expect(() => readFirstSheet(missing)).toThrow(new ParseRefusal('parse_failed'));
	});
});
