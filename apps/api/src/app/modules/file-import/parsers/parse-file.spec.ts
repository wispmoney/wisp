import {propose} from '../../../../../test/fixtures/proposed-layout.fixture';
import {camt053, createZip} from '../../../../../test/fixtures/statement-file.fixture';
import {Damage, damagedCopies, statementShowingDamage} from '../../../../../test/utils/damaged-copies';
import {filesWispReads, importFileIds, loadImportFile, statementFile} from '../../../../../test/utils/import-files';
import {ANSWER, WEB_PAGE_TABLE} from '../../../../../test/utils/layout-answers';
import {parseFile} from './parse-file';
import {MAX_ARCHIVE_ENTRIES, MAX_ARCHIVE_UNPACKED_BYTES, MAX_LAYOUT_COLUMNS} from './parse-limits';
import {ParseRefusal} from './parse-result';
import {readCsvLayout} from './tables/csv-layout-reader';
import {CSV_LAYOUTS} from './tables/csv-layouts';

const FILES = filesWispReads().map((file) => [file.id, file] as const);
const FILES_SHOWING_DAMAGE = filesWispReads().filter(statementShowingDamage);
const UNSEEN_DAMAGE: Record<string, Partial<Record<Damage, string>>> = {
	'nl/abn-amro/txt': {
		'cut mid-row': 'the cut falls in the closing text, and no closing balance shows the missing rows',
	},
};
const LAYOUTS_WITH_CLOSING_LINE = CSV_LAYOUTS.filter(({skipAfter}) => skipAfter).map(({id}) => id);
const FILES_WITH_CLOSING_LINE = filesWispReads().filter(({expected}) =>
	LAYOUTS_WITH_CLOSING_LINE.includes(expected.statements[0].layout ?? ''),
);
const REFUSED_FILES = importFileIds()
	.map(loadImportFile)
	.flatMap(({id, bytes, source: {read}}) =>
		read === 'built-in'
			? []
			: [{id, bytes, code: read === 'saved-mapping' ? 'layout_unknown' : read.refused} as const],
	);

const statement = (reference: string, sequence: string) =>
	camt053([{sequence, entries: [{amount: '1.00', reference}]}]);

describe('parseFile', () => {
	it('reads a plain statement file', () => {
		const result = parseFile(Buffer.from(statement('A', '1')));

		expect(result).toMatchObject({files: 1, formats: ['camt053'], statements: [{sequenceNumber: '1'}]});
	});

	it.each(FILES)('recognizes %s by its content and reads it field by field', (_id, {bytes, expected}) => {
		const result = parseFile(bytes);

		expect(result).toEqual({
			files: expected.files ?? 1,
			formats: [expected.format],
			layouts: expected.format === 'csv' ? [expected.statements[0].layout] : [],
			statements: expected.statements.map((statement) => ({
				layout: null,
				...statement,
				format: expected.format,
				bank: statement.bank ?? (expected.format.startsWith('revolut') ? 'Revolut' : null),
				servicerBic: statement.servicerBic ?? null,
			})),
		});
	});

	it.each(REFUSED_FILES)('refuses $id, which no built-in reader reads, with $code', ({bytes, code}) => {
		expect(() => parseFile(bytes)).toThrow(new ParseRefusal(code));
	});

	it('skips a pending row of a file left with one booked row, whose trailing delimiters still read', () => {
		const lines = statementFile('pl/mbank/csv').toString('utf8').split('\n');
		const oneBooked = lines.filter((line) => !/^2026-10-0[25];/.test(line)).join('\n');

		expect(
			parseFile(Buffer.from(oneBooked, 'utf8')).statements.map(({entriesSkipped, rows}) => [
				entriesSkipped,
				rows.map(({amount}) => amount),
			]),
		).toEqual([[1, ['-62.10']]]);
	});

	it.each(FILES.filter(([, {expected}]) => expected.format === 'csv'))(
		"reads %s with no other bank's built-in layout",
		(_id, {bytes, expected}) => {
			const own = CSV_LAYOUTS.find(({id}) => id === expected.statements[0].layout)!;
			const claimedBy = CSV_LAYOUTS.filter((layout) => {
				try {
					return readCsvLayout(bytes, [layout]) !== null;
				} catch {
					return false;
				}
			});

			expect(claimedBy.filter(({bank}) => bank !== own.bank).map(({id}) => id)).toEqual([]);
			expect(claimedBy).toContain(own);
		},
	);

	it.each(FILES_SHOWING_DAMAGE)(
		'refuses $id with a middle row altered, removed or cut, except damage listed as unseen',
		(file) => {
			const accepted = damagedCopies(file).filter(({copy}) => {
				try {
					return parseFile(copy);
				} catch (error) {
					if (error instanceof ParseRefusal) return false;
					throw error;
				}
			});

			expect(accepted.map(({damage}) => damage)).toEqual(Object.keys(UNSEEN_DAMAGE[file.id] ?? {}));
		},
	);

	it.each(FILES_WITH_CLOSING_LINE)(
		'refuses $id without its closing line, and wherever else it is cut before its last row is whole',
		({bytes, expected}) => {
			const rowsUpTo = (end: number) => {
				try {
					return parseFile(bytes.subarray(0, end)).statements.flatMap(({rows}) => rows).length;
				} catch (error) {
					if (error instanceof ParseRefusal) return error.code;
					throw error;
				}
			};
			const closingLine = bytes.lastIndexOf('\n', bytes.length - 2) + 1;
			const read = Array.from(bytes, (_, end) => rowsUpTo(end)).filter((rows) => typeof rows === 'number');

			expect(rowsUpTo(closingLine)).toBe('parse_failed');
			expect(new Set(read)).toEqual(new Set([expected.statements[0].rows.length]));
		},
	);

	it.each([
		{id: 'at/ing-at/csv'},
		{id: 'at/ing-at/csv-rewritten'},
		{id: 'de/deutsche-bank/csv-finanzplaner'},
		{id: 'de/deutsche-bank/csv-rewritten-finanzplaner'},
	])('refuses $id cut anywhere inside its last amount', ({id}) => {
		const bytes = statementFile(id);
		const amount = bytes.lastIndexOf(';') + 1;
		const cuts = Array.from({length: bytes.length - amount}, (_, index) => bytes.subarray(0, amount + index));

		const codes = cuts.map((cut) => {
			try {
				return parseFile(cut).statements.length;
			} catch (error) {
				if (error instanceof ParseRefusal) return error.code;
				throw error;
			}
		});

		expect(cuts.length).toBeGreaterThan(4);
		expect(new Set(codes)).toEqual(new Set(['parse_failed']));
	});

	it('reads an archive holding statements in several formats', () => {
		const archive = createZip([
			{name: 'a', content: statementFile('nl/abn-amro/mt940')},
			{name: 'b', content: statementFile('nl/abn-amro/camt-2026-03-05')},
			{name: 'c', content: statementFile('nl/abn-amro/txt')},
			{name: 'd', content: statementFile('lt/revolut/csv')},
		]);

		const result = parseFile(archive);

		expect(result.files).toBe(4);
		expect(result.formats).toEqual(['mt940', 'camt053', 'abnAmroTxt', 'revolutCsv']);
		expect(result.statements.map(({format}) => format)).toEqual([
			'mt940',
			'mt940',
			'mt940',
			'camt053',
			'abnAmroTxt',
			'revolutCsv',
			'revolutCsv',
		]);
	});

	it('unpacks an archive one level, skipping directories, whatever the entries are called', () => {
		const archive = createZip([
			{name: 'statements/', content: ''},
			{name: '../../outside.xml', content: statement('A', '1')},
			{name: 'no-extension', content: statement('B', '2'), method: 0},
		]);

		const result = parseFile(archive);

		expect(result.files).toBe(2);
		expect(result.statements.map(({rows}) => rows[0].bankReference)).toEqual(['A', 'B']);
	});

	it.each([
		{
			name: 'a table no layout reads',
			file: () => Buffer.from('Date,Amount\n2026-03-02,1.00\n'),
			code: 'layout_unknown',
		},
		{
			name: 'a table whose first rows sit on the lines a headerless built-in layout of its width skips',
			file: () =>
				Buffer.from(
					[
						'Fecha Operacion;Fecha Valor;Concepto;Importe EUR;Saldo',
						'05/11/2026;05/11/2026;Example Shop;-10,00;990,00',
						'06/11/2026;06/11/2026;Example Salary;1.000,00;1.990,00',
						'07/11/2026;07/11/2026;Example Rent;-500,00;1.490,00',
						'08/11/2026;08/11/2026;Example Cafe;-4,50;1.485,50',
						'',
					].join('\n'),
				),
			code: 'layout_unknown',
		},
		{name: 'plain text', file: () => Buffer.from('Example notes\nmore notes\n'), code: 'unsupported_format'},
		{
			name: 'XML that is not a statement',
			file: () => Buffer.from('<?xml version="1.0"?><Invoice/>'),
			code: 'unsupported_format',
		},
		{
			name: 'tab-separated text that is not an ABN AMRO export',
			file: () =>
				Buffer.from(
					`${['Example', 'EUR', '20260302', '1,00', '2,00', '20260302', '1,00', 'Example'].join('\t')}\r\n`,
				),
			code: 'unsupported_format',
		},
		{
			name: 'an old binary Excel file',
			file: () => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504)]),
			code: 'legacy_xls_not_supported',
		},
		{
			name: 'an archive holding an old binary Excel file',
			file: () =>
				createZip([
					{name: 'a', content: Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(8)])},
				]),
			code: 'legacy_xls_not_supported',
		},
		{
			name: 'a PDF whose text reads as a table',
			file: () => Buffer.from('%PDF-1.7\nDate,Amount\n2026-03-02,1.00\n%%EOF\n'),
			code: 'pdf_not_supported',
		},
		{
			name: 'an archive holding a PDF',
			file: () => createZip([{name: 'a', content: '%PDF-1.4\n%%EOF\n'}]),
			code: 'pdf_not_supported',
		},
		{
			name: 'a workbook whose first row is not the Revolut header',
			file: () =>
				createZip([
					{
						name: 'xl/workbook.xml',
						content:
							'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Example" sheetId="1" r:id="rId1"/></sheets></workbook>',
					},
					{
						name: 'xl/_rels/workbook.xml.rels',
						content:
							'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
					},
					{
						name: 'xl/worksheets/sheet1.xml',
						content:
							'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row></sheetData></worksheet>',
					},
				]),
			code: 'unsupported_format',
		},
		{
			name: 'an archive holding a workbook',
			file: () => createZip([{name: 'a.xlsx', content: statementFile('lt/revolut/xlsx')}]),
			code: 'unsupported_format',
		},
		{name: 'an empty archive', file: () => createZip([]), code: 'unsupported_format'},
		{
			name: 'an archive holding an archive',
			file: () =>
				createZip([{name: 'inner.zip', content: createZip([{name: 'a.xml', content: statement('A', '1')}])}]),
			code: 'unsupported_format',
		},
		{
			name: 'an archive with one entry that is not a statement',
			file: () =>
				createZip([
					{name: 'a.xml', content: statement('A', '1')},
					{name: 'readme.txt', content: 'Example notes'},
				]),
			code: 'unsupported_format',
		},
		{
			name: 'a zip bomb whose entry claims to be small',
			file: () =>
				createZip([
					{name: 'a.xml', content: Buffer.alloc(MAX_ARCHIVE_UNPACKED_BYTES + 1, 0x20), declaredSize: 100},
				]),
			code: 'archive_too_large',
		},
		{
			name: 'entries that are each small but together unpack past the limit',
			file: () =>
				createZip(
					Array.from({length: 3}, (_, index) => ({
						name: `${index}.xml`,
						content: Buffer.alloc(MAX_ARCHIVE_UNPACKED_BYTES / 2, 0x20),
					})),
				),
			code: 'archive_too_large',
		},
		{
			name: 'more entries than an archive may hold',
			file: () =>
				createZip(
					Array.from({length: MAX_ARCHIVE_ENTRIES + 1}, (_, index) => ({name: `${index}`, content: ''})),
				),
			code: 'too_many_files',
		},
		{
			name: 'an entry whose checksum does not match',
			file: () => createZip([{name: 'a.xml', content: statement('A', '1'), crc: 1}]),
			code: 'parse_failed',
		},
		{
			name: "a built-in layout's file whose amounts carry another currency than the layout reads",
			file: () =>
				Buffer.from(statementFile('pl/mbank/csv').toString('latin1').replace(/ PLN;/g, ' EUR;'), 'latin1'),
			code: 'layout_not_recognized',
		},
		{
			name: 'a truncated archive',
			file: () => createZip([{name: 'a.xml', content: statement('A', '1')}]).subarray(0, 60),
			code: 'parse_failed',
		},
	])('refuses $name with $code', ({file, code}) => {
		expect(() => parseFile(file())).toThrow(new ParseRefusal(code as ParseRefusal['code']));
	});

	describe('with the table of a web page and its saved layout', () => {
		const savedLayout = () => propose(WEB_PAGE_TABLE, ANSWER.webPageTable).layout;
		const page = WEB_PAGE_TABLE.toString('latin1');
		const changed = (from: string, to: string) => {
			expect(page).toContain(from);
			return Buffer.from(page.replace(from, to), 'latin1');
		};

		it.each([
			{name: 'as the bank writes it', file: () => WEB_PAGE_TABLE},
			{name: 'in UTF-8, whatever charset it declares', file: () => Buffer.from(page, 'utf8')},
			{name: 'with a line break inside a cell', file: () => changed('Alquiler Piso', 'Alquiler<br>Piso')},
		])('reads every row $name', ({file}) => {
			const [{rows}] = parseFile(file(), [savedLayout()]).statements;

			expect(rows.map(({description, amount, balanceAfter}) => [description, amount, balanceAfter])).toEqual([
				['Nómina Empresa Ejemplo', '2000.00', '3500.00'],
				['Alquiler Piso Ejemplo', '-1234.56', '2265.44'],
				['Compra en Cafetería Ejemplo', '-4.50', '2260.94'],
				['Compra en Cafetería Ejemplo', '-4.50', '2256.44'],
				['Recibo Compañía Ejemplo & Hijos', '-62.10', '2194.34'],
				['Devolución Tienda Ejemplo', '25.00', '2219.34'],
			]);
		});

		it.each([
			{
				name: 'without a table',
				file: () => Buffer.from(page.replace(/<table>.*<\/table>/s, '<p>1,00</p>'), 'latin1'),
				code: 'unsupported_format',
			},
			{
				name: 'with a second table',
				file: () => changed('</table>', '</table><table><tr><td>Example</td></tr></table>'),
				code: 'unsupported_format',
			},
			{
				name: 'with a table inside a cell',
				file: () => changed('Cuenta Ejemplo', '<table><tr><td>Cuenta Ejemplo</td></tr></table>'),
				code: 'unsupported_format',
			},
			{
				name: 'with a cell over two columns',
				file: () => changed('<td class="line"><font class="line"><b>Lista', '<td colspan="2"><font><b>Lista'),
				code: 'unsupported_format',
			},
			{
				name: 'with a cell over two rows',
				file: () => changed('<td class="line"><font class="line"><b>Lista', '<td rowspan="2"><font><b>Lista'),
				code: 'unsupported_format',
			},
			{
				name: 'inside an archive',
				file: () => createZip([{name: 'a.xls', content: WEB_PAGE_TABLE}]),
				code: 'unsupported_format',
			},
			{
				name: 'cut between two rows',
				file: () => WEB_PAGE_TABLE.subarray(0, page.lastIndexOf('<tr>', page.indexOf('02/11/2026'))),
				code: 'parse_failed',
			},
			{
				name: 'with bytes its declared charset does not have',
				file: () => changed('charset=iso-8859-1', 'charset=utf-8'),
				code: 'parse_failed',
			},
			{
				name: 'with a value past the last column a layout reads',
				file: () => changed('<tr>', `<tr>${'<td>'.repeat(MAX_LAYOUT_COLUMNS)}<td>Example`),
				code: 'parse_failed',
			},
		])('refuses a web page $name with $code', ({file, code}) => {
			expect(() => parseFile(file(), [savedLayout()])).toThrow(new ParseRefusal(code as ParseRefusal['code']));
		});
	});
});
