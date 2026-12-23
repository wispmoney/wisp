import {PASSWORD_PROTECTED_XLS, createOldExcel, replaceBytes} from '../../../../../test/fixtures/old-excel.fixture';
import {propose} from '../../../../../test/fixtures/proposed-layout.fixture';
import {camt053, createWorkbook, createZip} from '../../../../../test/fixtures/statement-file.fixture';
import {Damage, damagedCopies, statementShowingDamage} from '../../../../../test/utils/damaged-copies';
import {filesWispReads, importFileIds, loadImportFile, statementFile} from '../../../../../test/utils/import-files';
import {ANSWER, OLD_EXCEL, WEB_PAGE_TABLE} from '../../../../../test/utils/layout-answers';
import {parseFile} from './parse-file';
import {MAX_ARCHIVE_ENTRIES, MAX_ARCHIVE_UNPACKED_BYTES, MAX_LAYOUT_COLUMNS} from './parse-limits';
import {ParseRefusal} from './parse-result';
import {readCsvLayout} from './tables/csv-layout-reader';
import {CSV_LAYOUTS} from './tables/csv-layouts';
import {sampleTable} from './tables/table-sample';

const FILES = filesWispReads().map((file) => [file.id, file] as const);
const FILES_SHOWING_DAMAGE = filesWispReads().filter(statementShowingDamage);
const CUT_IN_CLOSING_TEXT = 'the cut falls in the closing text, and no closing balance shows the missing rows';
const UNSEEN_DAMAGE: Record<string, Partial<Record<Damage, string>>> = {
	'nl/abn-amro/txt': {'cut mid-row': CUT_IN_CLOSING_TEXT},
	'nl/abn-amro/txt-payment-kinds': {'cut mid-row': CUT_IN_CLOSING_TEXT},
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
			name: 'an archive holding an old Excel file',
			file: () => createZip([{name: 'a.xls', content: OLD_EXCEL.bankinterCard}]),
			code: 'unsupported_format',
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

	describe('with an old Excel file and its saved layout', () => {
		it('reads texts whole that the file splits over records, and days that count from 1904', () => {
			const {layout} = propose(OLD_EXCEL.splitText, ANSWER.splitText);

			const [{rows}] = parseFile(OLD_EXCEL.splitText, [layout]).statements;

			const words = (row: number) => Array.from({length: 14}, (_, word) => `word${row}x${word}`).join(' ');
			expect(rows.map(({description}) => description)).toEqual(
				Array.from({length: 130}, (_, row) => `${row % 2 ? 'Zażółć' : 'Café'} ${row} ${words(row)}`),
			);
			expect([rows[0], rows[1], rows[129]].map(({bookingDate, amount}) => [bookingDate, amount])).toEqual([
				['2026-06-01', '-0.25'],
				['2026-06-02', '-1.25'],
				['2026-10-08', '-129.25'],
			]);
		});

		it('reads a text that changes its character size where a new record carries it on', () => {
			const {layout} = propose(OLD_EXCEL.splitText, ANSWER.splitText);
			const wide = (text: string) => Buffer.from(text, 'utf16le').toString('hex');
			const start = 'Zażółć 113 word113x0 word113x1 word113x2 ';
			const rest = Array.from({length: 11}, (_, word) => `word113x${word + 3}`).join(' ');
			const beginning = (length: number) =>
				`${Buffer.from(Uint16Array.of(length).buffer).toString('hex')} 09 0200 ${wide('Zażółć 113')}`;
			const narrowRest = Buffer.from(rest + rest, 'latin1').toString('hex');
			const file = [
				[beginning(start.length + rest.length), beginning(start.length + rest.length * 2)],
				[`01 ${wide(rest)}`, `00 ${narrowRest}`],
			].reduce((changed, [from, to]) => replaceBytes(changed, from, to), OLD_EXCEL.splitText);

			const [{rows}] = parseFile(file, [layout]).statements;

			expect(rows[113].description).toBe(start + rest + rest);
		});

		const CARD = OLD_EXCEL.bankinterCard;
		const cardLayout = () => propose(CARD, ANSWER.bankinterCard).layout;
		const cardRows = (file: Buffer) =>
			parseFile(file, [cardLayout()]).statements.flatMap(({rows}) =>
				rows.map(({bookingDate, description, amount}) => [bookingDate, description, amount].join(' ')),
			);
		const CARD_ROWS = [
			'2026-11-02 TIENDA EJEMPLO -27.45',
			'2026-11-05 CAFETERÍA EJEMPLO -4.50',
			'2026-11-05 CAFETERÍA EJEMPLO -4.50',
			'2026-11-09 LIBRERÍA EJEMPLO -61.57',
			'2026-11-12 DEVOLUCIÓN TIENDA EJEMPLO 10.01',
		];
		const LAST_AMOUNT = '7e02 0a00 0a00 0200';

		it.each([
			{
				name: 'reads a text stored in its own cell',
				file: () =>
					replaceBytes(CARD, 'fd00 0a00 0600 0100 0f00 0600 0000', '0402 0a00 0600 0100 0f00 0100 0041'),
				rows: CARD_ROWS.with(0, '2026-11-02 A -27.45'),
			},
			{
				name: 'leaves out the figures of a chart on the sheet',
				file: () =>
					replaceBytes(
						CARD,
						'ec00 5000 0f00 02f0 4800 0000 1000 08f0 0800 0000 0100 0000 0004 0000 0f00 03f0 3000 0000 0f00 04f0 2800 0000 0100',
						'0908 1000 0006 2000 bb0d cc07 0000 0000 0600 0000 0302 0e00 0c00 0000 0f00 0000 0000 40a0 e640 0a00 0000 ec00 2600',
					),
				rows: CARD_ROWS,
			},
		])('$name', ({file, rows}) => {
			expect(cardRows(file())).toEqual(rows);
		});

		it.each([
			{
				name: 'protected with a password',
				file: () => PASSWORD_PROTECTED_XLS,
				code: 'legacy_xls_not_supported',
			},
			{
				name: 'made by Excel 95',
				file: () => {
					const entry = (name: string) =>
						Buffer.from(name, 'utf16le').toString('hex').padEnd(128, '0') +
						(name.length * 2 + 2).toString(16).padStart(2, '0');
					return replaceBytes(CARD, entry('Workbook'), entry('Book'));
				},
				code: 'legacy_xls_not_supported',
			},
			{
				name: "whose workbook has an older version's number",
				file: () => replaceBytes(CARD, '0908 1000 0006 0500', '0908 1000 0005 0500'),
				code: 'legacy_xls_not_supported',
			},
			{
				name: 'that is another Office file with a workbook inside it',
				file: () => {
					const folder = `${Buffer.from('\x01Ole', 'utf16le').toString('hex').padEnd(128, '0')} 0a00`;
					const inFolder = replaceBytes(
						CARD,
						`${folder} 0200 ffff ffff ffff ffff ffff ffff`,
						`${folder} 0100 ffff ffff ffff ffff 0100 0000`,
					);
					return replaceBytes(
						inFolder,
						'1600 0500 ffff ffff ffff ffff 0100 0000',
						'1600 0500 ffff ffff ffff ffff 0300 0000',
					);
				},
				code: 'legacy_xls_not_supported',
			},
			{
				name: 'whose first sheet is a chart',
				file: () => replaceBytes(CARD, '0908 1000 0006 1000', '0908 1000 0006 2000'),
				code: 'parse_failed',
			},
			{
				name: 'holding a formula',
				file: () => replaceBytes(CARD, LAST_AMOUNT, '0600 0a00 0a00 0200'),
				code: 'parse_failed',
			},
			{
				name: 'holding a text with formats of its own',
				file: () => replaceBytes(CARD, LAST_AMOUNT, 'd600 0a00 0a00 0200'),
				code: 'parse_failed',
			},
			{
				name: 'whose record of several numbers states fewer than it holds',
				file: () =>
					replaceBytes(
						OLD_EXCEL.caixabankShort,
						'0300 0000 1500 0ad4 0200 1500 0ad4 0200 0100',
						'0300 0000 1500 0ad4 0200 1500 0ad4 0200 0000',
					),
				code: 'parse_failed',
			},
			{
				name: 'holding a cell that is true or false',
				file: () => replaceBytes(CARD, LAST_AMOUNT, '0502 0a00 0a00 0200'),
				code: 'parse_failed',
			},
			{
				name: 'with a value past the last column a layout reads',
				file: () => replaceBytes(CARD, LAST_AMOUNT, '7e02 0a00 0a00 c800'),
				code: 'parse_failed',
			},
			{
				name: 'with two values in one cell',
				file: () => replaceBytes(CARD, LAST_AMOUNT, '7e02 0a00 0a00 0100'),
				code: 'parse_failed',
			},
			{
				name: 'naming a text it does not hold',
				file: () => replaceBytes(CARD, 'fd00 0a00 0a00 0100 0f00 0900', 'fd00 0a00 0a00 0100 0f00 6300'),
				code: 'parse_failed',
			},
			{
				name: 'whose workbook loops in its small sectors',
				file: () => replaceBytes(CARD, '2500 0000 feff ffff', '2500 0000 0500 0000'),
				code: 'parse_failed',
			},
			{
				name: 'whose workbook loops in its sectors',
				file: () => replaceBytes(OLD_EXCEL.splitText, '4d00 0000 feff ffff', '4d00 0000 0500 0000'),
				code: 'parse_failed',
			},
			{
				name: 'whose workbook leads outside the file',
				file: () => replaceBytes(CARD, '2500 0000 feff ffff', '2500 0000 00ff 0000'),
				code: 'parse_failed',
			},
			{
				name: 'stating a longer workbook than it holds',
				file: () => replaceBytes(CARD, '0000 0000 7209 0000', '0000 0000 8209 0000'),
				code: 'parse_failed',
			},
			{
				name: 'stating a workbook of 1 GB',
				file: () => replaceBytes(CARD, '0000 0000 7209 0000', '0000 0000 0000 0040'),
				code: 'parse_failed',
			},
			{
				name: 'stating a workbook that ends between two rows',
				file: () => replaceBytes(CARD, '0000 0000 7209 0000', '0000 0000 6608 0000'),
				code: 'parse_failed',
			},
		])('refuses an old Excel file $name with $code', ({file, code}) => {
			expect(() => parseFile(file(), [cardLayout()])).toThrow(new ParseRefusal(code as ParseRefusal['code']));
		});

		it.each([
			{name: 'a short', file: CARD, layout: cardLayout},
			{
				name: 'a long',
				file: OLD_EXCEL.splitText,
				layout: () => propose(OLD_EXCEL.splitText, ANSWER.splitText).layout,
			},
		])('refuses $name old Excel file wherever it is cut', ({file, layout}) => {
			const saved = layout();
			const cuts = Array.from({length: Math.ceil((file.length - 8) / 100)}, (_, index) =>
				file.subarray(0, 8 + index * 100),
			);

			const codes = cuts.map((cut) => {
				try {
					return parseFile(cut, [saved]).statements[0].rows.length;
				} catch (error) {
					if (error instanceof ParseRefusal) return error.code;
					throw error;
				}
			});

			expect(new Set(codes)).toEqual(new Set(['parse_failed']));
		});
	});

	describe('with a list of pending payments below the table', () => {
		type Row = Array<string | number | null>;
		const HEADER: Row = ['FECHA', 'COMERCIO/CAJERO', 'IMPORTE'];
		const TITLE: Row = ['MOVIMIENTOS PENDIENTES'];
		const TOTAL: Row = ['Total Movimientos Espera', null, -9.5];
		const PENDING: Row[] = [
			[46338, 'KIOSCO EJEMPLO', -2.5],
			[46339, 'LIBRERÍA EJEMPLO', -4],
			[46340, 'KIOSCO EJEMPLO', -3],
		];
		const BOOKED: Row[] = [
			['Número de tarjeta: Tarjeta Ejemplo (....1111)'],
			HEADER,
			[46328, 'TIENDA EJEMPLO', -27.45],
			[46331, 'CAFETERÍA EJEMPLO', -4.5],
			['Total Crédito', null, -31.95],
		];
		const list = (...rows: Row[]) => [...BOOKED, TITLE, HEADER, ...rows, TOTAL];
		const asCsv = (rows: Row[]) =>
			Buffer.from(
				rows
					.map((row) => HEADER.map((_, column) => row[column] ?? '').join(';'))
					.join('\n')
					.replace(/463(\d\d)/g, (_, day: string) => `${String(Number(day) - 26).padStart(2, '0')}/11/2026`)
					.concat('\n'),
			);
		const FORMATS = [
			{format: '.xlsx', file: createWorkbook},
			{format: '.xls', file: createOldExcel},
			{format: 'CSV', file: asCsv},
		];
		const LISTS = [
			{pending: 'no list', rows: BOOKED, skipped: 0},
			{
				pending: 'an empty list',
				rows: [...list().slice(0, -1), ['Total Movimientos Espera', null, 0]],
				skipped: 0,
			},
			{pending: 'one payment', rows: list(PENDING[0]), skipped: 1},
			{pending: 'several payments and no total', rows: list(...PENDING).slice(0, -1), skipped: 3},
			{pending: 'several payments', rows: list(...PENDING), skipped: 3},
		];

		it.each(FORMATS.flatMap((format) => LISTS.map((from) => ({...format, from}))))(
			'reads every booked row of a $format file and counts the pending ones as skipped, with a layout saved from $from.pending',
			({file, from}) => {
				expect(sampleTable(file(from.rows))).toEqual(sampleTable(file(BOOKED)));
				const {layout} = propose(file(from.rows), ANSWER.bankinterCard);

				const read = LISTS.map(({rows}) => parseFile(file(rows), [layout]).statements);

				expect(
					read.map((statements) =>
						statements.map(({rows, entriesSkipped}) => ({
							rows: rows.map(({bookingDate, description, amount}) => [
								bookingDate,
								description,
								Number(amount),
							]),
							entriesSkipped,
						})),
					),
				).toEqual(
					LISTS.map(({skipped}) => [
						{
							rows: [
								['2026-11-02', 'TIENDA EJEMPLO', -27.45],
								['2026-11-05', 'CAFETERÍA EJEMPLO', -4.5],
							],
							entriesSkipped: skipped,
						},
					]),
				);
			},
		);

		it('finds the delimiter of a file with decimal commas whose list is longer than its table', () => {
			const pending = Array.from({length: 9}, (_, day) => `${day + 14}/11/2026;BAR;-${day + 1},50`);
			const lines = [
				'FECHA;COMERCIO/CAJERO;IMPORTE',
				'02/11/2026;TIENDA EJEMPLO;-27,45',
				'05/11/2026;CAFETERÍA EJEMPLO;-4,50',
				'MOVIMIENTOS PENDIENTES',
				'FECHA;COMERCIO/CAJERO;IMPORTE',
				...pending,
				'Total Movimientos Espera;;-49,50',
				'',
			];

			expect(sampleTable(Buffer.from(lines.join('\n')))).toMatchObject({
				shape: {delimiter: ';'},
				rowCount: 2,
				skipAfter: 0,
			});
		});

		it.each([
			{name: 'has no title', rows: [...BOOKED, HEADER, ...PENDING, TOTAL]},
			{
				name: 'has a title naming payments booked and not billed yet',
				rows: [...BOOKED, ['MOVIMIENTOS PENDIENTES DE LIQUIDAR'], HEADER, ...PENDING, TOTAL],
			},
			{
				name: 'has other columns',
				rows: [...BOOKED, TITLE, ['FECHA', 'COMERCIO/CAJERO', 'SALDO'], ...PENDING, TOTAL],
			},
			{name: 'is followed by a row of its own', rows: [...list(...PENDING), [46341, 'TIENDA EJEMPLO', -8]]},
			{
				name: 'is followed by a row of its own, below a first table without a total',
				rows: [...BOOKED.slice(0, -1), ...list(...PENDING).slice(BOOKED.length), [46341, 'TIENDA EJEMPLO', -8]],
			},
			{
				name: 'is followed by a table with another title',
				rows: [...list(...PENDING), ['OTRA TARJETA'], HEADER, [46341, 'TIENDA EJEMPLO', -8]],
			},
			{
				name: 'ends in a row without its amount',
				rows: [...BOOKED, TITLE, HEADER, ...PENDING, [46341, 'TIENDA EJEMPLO']],
			},
		])('refuses a file whose second table $name', ({rows}) => {
			const {layout} = propose(createWorkbook(BOOKED), ANSWER.bankinterCard);

			for (const {file} of FORMATS) {
				const sample = sampleTable(file(rows));
				expect(sample && sample.rowsAbove + sample.rowsBelow).not.toBe(0);
				expect(() => parseFile(file(rows), [layout])).toThrow(ParseRefusal);
			}
		});
	});
});
