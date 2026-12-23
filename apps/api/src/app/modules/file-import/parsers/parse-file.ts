import {looksLikeAbnAmroTxt, parseAbnAmroTxt} from './banks/abn-amro-txt';
import {looksLikeRevolutCsv, parseRevolutCsv, parseRevolutXlsx} from './banks/revolut';
import {isWorkbook, readWorkbook} from './containers/workbook';
import {type WorkbookSheet} from './containers/workbook-sheet';
import {isZip, readZipEntries} from './containers/zip-reader';
import {looksLikeCamt053, parseCamt053} from './formats/camt053';
import {looksLikeMt940, parseMt940} from './formats/mt940';
import {looksLikeOfx, parseOfx} from './formats/ofx';
import {MAX_ROWS_PER_DROP} from './parse-limits';
import {NormalizedStatement, ParseRefusal, ParseResult, StatementFormat} from './parse-result';
import {CsvLayout} from './tables/csv-layout';
import {TableSource, readCsvLayout} from './tables/csv-layout-reader';
import {CSV_LAYOUTS} from './tables/csv-layouts';
import {holdsTable} from './tables/table-sample';

/** XLS: `.xls` workbooks are old binary Office files (OLE2 compound documents) with this signature. */
const LEGACY_XLS_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PDF_SIGNATURE = Buffer.from('%PDF-');

const WORKBOOK_LAYOUTS = CSV_LAYOUTS.filter(({source}) => source === 'xlsx');

type Document = {format: StatementFormat; layout?: string; statements: NormalizedStatement[]};

export function parseFile(bytes: Uint8Array, owned: readonly CsvLayout[] = []): ParseResult {
	const sheet = readWorkbook(bytes);
	if (sheet) return collect([bytes], () => parseWorkbook(bytes, sheet, owned));
	if (!isZip(bytes)) return collect([bytes], (document) => parseDocument(document, owned));
	const documents = readZipEntries(bytes).map(({content}) => content);
	if (documents.length === 0) throw new ParseRefusal('unsupported_format');
	return collect(documents, (document) => {
		try {
			return parseDocument(document, owned);
		} catch (error) {
			if (error instanceof ParseRefusal && error.code === 'layout_unknown') {
				throw new ParseRefusal('unsupported_format');
			}
			throw error;
		}
	});
}

function collect(documents: readonly Uint8Array[], parse: (document: Uint8Array) => Document): ParseResult {
	const formats = new Set<StatementFormat>();
	const layouts = new Set<string>();
	const statements: NormalizedStatement[] = [];
	let rows = 0;
	for (const document of documents) {
		const {format, layout, statements: parsed} = parse(document);
		formats.add(format);
		if (layout) layouts.add(layout);
		for (const statement of parsed) {
			rows += statement.rows.length;
			if (rows > MAX_ROWS_PER_DROP) throw new ParseRefusal('too_many_rows');
			statements.push(statement);
		}
	}
	return {files: documents.length, formats: [...formats], layouts: [...layouts], statements};
}

function parseWorkbook(bytes: Uint8Array, sheet: WorkbookSheet, owned: readonly CsvLayout[]): Document {
	try {
		return {format: 'revolutXlsx', statements: parseRevolutXlsx(sheet)};
	} catch (error) {
		if (!(error instanceof ParseRefusal && error.code === 'unsupported_format')) throw error;
	}
	return readBuiltIn(bytes, new TableSource(bytes, sheet), owned, WORKBOOK_LAYOUTS);
}

function parseDocument(bytes: Uint8Array, owned: readonly CsvLayout[]): Document {
	if (startsWith(bytes, LEGACY_XLS_SIGNATURE)) throw new ParseRefusal('legacy_xls_not_supported');
	if (isPdf(bytes)) throw new ParseRefusal('pdf_not_supported');
	if (isZip(bytes) || isWorkbook(bytes)) throw new ParseRefusal('unsupported_format');
	if (looksLikeCamt053(bytes)) return {format: 'camt053', statements: parseCamt053(bytes)};
	if (looksLikeRevolutCsv(bytes)) return {format: 'revolutCsv', statements: parseRevolutCsv(bytes)};
	if (looksLikeMt940(bytes)) return {format: 'mt940', statements: parseMt940(bytes)};
	if (looksLikeAbnAmroTxt(bytes)) return {format: 'abnAmroTxt', statements: parseAbnAmroTxt(bytes)};
	if (looksLikeOfx(bytes)) return {format: 'ofx', statements: parseOfx(bytes)};
	return readBuiltIn(bytes, new TableSource(bytes), owned, CSV_LAYOUTS);
}

function readBuiltIn(
	bytes: Uint8Array,
	source: TableSource,
	owned: readonly CsvLayout[],
	layouts: readonly CsvLayout[],
): Document {
	let nearMiss: ParseRefusal | null = null;
	try {
		const csv = readCsvLayout(source, layouts);
		if (csv) return {format: 'csv', layout: csv.layout.id, statements: csv.statements};
	} catch (error) {
		if (!(error instanceof ParseRefusal && error.code === 'layout_not_recognized')) throw error;
		nearMiss = error;
	}
	return readOwned(bytes, source, owned, nearMiss);
}

function readOwned(
	bytes: Uint8Array,
	source: TableSource,
	owned: readonly CsvLayout[],
	nearMiss: ParseRefusal | null,
): Document {
	let read: ReturnType<typeof readCsvLayout> = null;
	try {
		read = owned.length > 0 ? readCsvLayout(source, owned, {owned: true}) : null;
	} catch (error) {
		if (!(error instanceof ParseRefusal && error.code === 'layout_not_recognized')) throw error;
		nearMiss ??= error;
	}
	if (read) return {format: 'csv', layout: read.layout.id, statements: read.statements};
	if (nearMiss) throw nearMiss;
	throw new ParseRefusal(holdsTable(bytes, source.workbook()) ? 'layout_unknown' : 'unsupported_format');
}

export function isPdf(bytes: Uint8Array): boolean {
	return startsWith(bytes, PDF_SIGNATURE);
}

function startsWith(bytes: Uint8Array, signature: Buffer): boolean {
	return (
		bytes.byteLength >= signature.length &&
		signature.equals(Buffer.from(bytes.buffer, bytes.byteOffset, signature.length))
	);
}
