import {MAX_LAYOUT_COLUMNS, MAX_XLS_CELLS, MAX_XLS_TEXT_CHARACTERS} from '../parse-limits';
import {ParseRefusal} from '../parse-result';
import {readTopLevelStream} from './compound-file';
import {type WorkbookCell, type WorkbookSheet} from './workbook-sheet';

/** XLS: record types, as MS-XLS 2.3 numbers them. */
const BEGIN = 0x0809;
const END = 0x000a;
const CONTINUE = 0x003c;
const PASSWORD = 0x002f;
const DATE_1904 = 0x0022;
const SHEET = 0x0085;
const SHARED_TEXTS = 0x00fc;
const SHARED_TEXT = 0x00fd;
const TEXT = 0x0204;
const NUMBER = 0x0203;
const SHORT_NUMBER = 0x027e;
const SHORT_NUMBERS = 0x00bd;
const FORMULA = 0x0006;
const TRUTH_OR_ERROR = 0x0205;
const FORMATTED_TEXT = 0x00d6;

const EXCEL_97 = 0x0600;
const WORKSHEET = 0x0010;

/** XLS: flags before a text: two bytes per character, phonetic text after it, formatting runs after it. */
const WIDE = 0x1;
const PHONETIC = 0x4;
const FORMATTED = 0x8;

/** Node.js: the codes of a number read past a buffer's end. */
const READ_PAST_THE_END: readonly unknown[] = ['ERR_OUT_OF_RANGE', 'ERR_BUFFER_OUT_OF_BOUNDS'];

type XlsRecord = {type: number; data: Buffer; continued: Buffer[]};

export function readXls(bytes: Uint8Array): WorkbookSheet {
	try {
		const stream = readTopLevelStream(bytes, 'Workbook');
		if (!stream) throw new ParseRefusal('legacy_xls_not_supported');
		const {sheetStart, texts, dateSystem} = readGlobals(stream);
		return {rows: readRows(stream, sheetStart, texts), dateSystem};
	} catch (error) {
		if (READ_PAST_THE_END.includes((error as {code?: unknown}).code)) throw new ParseRefusal('parse_failed');
		throw error;
	}
}

function readGlobals(stream: Buffer) {
	if (readBeginning(stream, 0).version !== EXCEL_97) throw new ParseRefusal('legacy_xls_not_supported');
	let sheetStart: number | null = null;
	let texts: string[] = [];
	let dateSystem: WorkbookSheet['dateSystem'] = '1900';
	for (const {type, data, continued} of recordsFrom(stream, 0)) {
		if (type === PASSWORD) throw new ParseRefusal('legacy_xls_not_supported');
		if (type === SHEET) sheetStart ??= data.readUInt32LE(0);
		if (type === DATE_1904 && data.readUInt16LE(0) === 1) dateSystem = '1904';
		if (type === SHARED_TEXTS) texts = readSharedTexts([data, ...continued]);
	}
	if (sheetStart === null) throw new ParseRefusal('parse_failed');
	return {sheetStart, texts, dateSystem};
}

function readBeginning(stream: Buffer, start: number): {version: number; content: number} {
	if (stream.readUInt16LE(start) !== BEGIN) throw new ParseRefusal('parse_failed');
	return {version: stream.readUInt16LE(start + 4), content: stream.readUInt16LE(start + 6)};
}

/** XLS: a chart on a sheet is a part of its own inside the sheet's, with its figures in cell records: left out. */
function* recordsFrom(stream: Buffer, start: number): Generator<XlsRecord> {
	let depth = 0;
	let offset = start;
	const next = () => {
		const type = stream.readUInt16LE(offset);
		const dataStart = offset + 4;
		offset = dataStart + stream.readUInt16LE(offset + 2);
		if (offset > stream.length) throw new ParseRefusal('parse_failed');
		return {type, data: stream.subarray(dataStart, offset)};
	};
	do {
		const record = next();
		const continued: Buffer[] = [];
		while (offset + 1 < stream.length && stream.readUInt16LE(offset) === CONTINUE) continued.push(next().data);
		if (record.type === BEGIN) depth++;
		else if (record.type === END) depth--;
		else if (depth === 1) yield {...record, continued};
	} while (depth > 0);
}

function readRows(stream: Buffer, sheetStart: number, texts: readonly string[]): WorkbookSheet['rows'] {
	if (readBeginning(stream, sheetStart).content !== WORKSHEET) throw new ParseRefusal('parse_failed');
	const rows: WorkbookSheet['rows'] = [];
	let lastRow = -1;
	let cellCount = 0;
	let characterCount = 0;
	for (const {type, data} of recordsFrom(stream, sheetStart)) {
		const cells = readCells(type, data, texts);
		if (cells.length === 0) continue;
		const row = data.readUInt16LE(0);
		const column = data.readUInt16LE(2);
		if (row > lastRow) rows.push([]);
		const target = rows[rows.length - 1];
		if (row < lastRow || column < target.length || column + cells.length > MAX_LAYOUT_COLUMNS)
			throw new ParseRefusal('parse_failed');
		lastRow = row;
		cellCount += column + cells.length - target.length;
		for (const {value} of cells) characterCount += value.length;
		if (cellCount > MAX_XLS_CELLS || characterCount > MAX_XLS_TEXT_CHARACTERS)
			throw new ParseRefusal('archive_too_large');
		while (target.length < column) target.push(null);
		target.push(...cells);
	}
	return rows;
}

function readCells(type: number, data: Buffer, texts: readonly string[]): WorkbookCell[] {
	switch (type) {
		case SHARED_TEXT:
			return [textCell(texts[data.readUInt32LE(6)])];
		case TEXT:
			return [textCell(ownText(data))];
		case NUMBER:
			return [numberCell(data.readDoubleLE(6))];
		case SHORT_NUMBER:
			return [numberCell(shortNumber(data, 6))];
		case SHORT_NUMBERS:
			return shortNumbers(data).map(numberCell);
		// apps/api/docs/file-import-tables.md, "Workbooks and web page tables": a workbook cell that is neither text
		// nor a number refuses the file.
		case FORMULA:
		case TRUTH_OR_ERROR:
		case FORMATTED_TEXT:
			throw new ParseRefusal('parse_failed');
		default:
			return [];
	}
}

function textCell(value: string | undefined): WorkbookCell {
	if (value === undefined) throw new ParseRefusal('parse_failed');
	return {type: 'string', value};
}

function ownText(data: Buffer): string | undefined {
	const length = data.readUInt16LE(6);
	const text = characterText(data, 9, length, isWide(data.readUInt8(8)));
	return text.length === length ? text : undefined;
}

function numberCell(value: number): WorkbookCell {
	if (!Number.isFinite(value)) throw new ParseRefusal('parse_failed');
	return {type: 'number', value: String(value)};
}

function shortNumbers(data: Buffer): number[] {
	const firstColumn = data.readUInt16LE(2);
	const lastColumn = data.readUInt16LE(data.length - 2);
	const count = lastColumn - firstColumn + 1;
	if (count * 6 + 6 !== data.length) throw new ParseRefusal('parse_failed');
	return Array.from({length: count}, (_, index) => shortNumber(data, 6 + index * 6));
}

/** XLS: 30 bits of a whole number or of a double's start, a flag telling which, and one for a value times 100. */
function shortNumber(data: Buffer, offset: number): number {
	const bits = data.readInt32LE(offset);
	const double = Buffer.alloc(8);
	double.writeInt32LE(bits & ~3, 4);
	const value = bits & 2 ? bits >> 2 : double.readDoubleLE(0);
	return bits & 1 ? value / 100 : value;
}

function readSharedTexts(pieces: readonly Buffer[]): string[] {
	let index = 0;
	let piece = pieces[index];
	let offset = 8;
	const nextPiece = () => {
		index++;
		if (index === pieces.length) throw new ParseRefusal('parse_failed');
		piece = pieces[index];
		offset = 0;
	};
	const readText = (length: number, startsWide: boolean) => {
		let text = '';
		let wide = startsWide;
		while (text.length < length) {
			if (offset === piece.length) {
				nextPiece();
				// XLS: a text carried on in a new record states its character size again.
				wide = isWide(piece.readUInt8(0));
				offset = 1;
			}
			const size = wide ? 2 : 1;
			const characters = Math.min(length - text.length, Math.floor((piece.length - offset) / size));
			if (characters === 0) throw new ParseRefusal('parse_failed');
			text += characterText(piece, offset, characters, wide);
			offset += characters * size;
		}
		return text;
	};
	const skip = (length: number) => {
		for (let left = length; left > 0;) {
			if (offset === piece.length) nextPiece();
			const skipped = Math.min(left, piece.length - offset);
			offset += skipped;
			left -= skipped;
		}
	};
	const texts: string[] = [];
	for (let count = piece.readUInt32LE(4); count > 0; count--) {
		if (offset === piece.length) nextPiece();
		const length = piece.readUInt16LE(offset);
		const flags = piece.readUInt8(offset + 2);
		offset += 3;
		const formattingSize = flags & FORMATTED ? piece.readUInt16LE(offset) * 4 : 0;
		if (flags & FORMATTED) offset += 2;
		const phoneticSize = flags & PHONETIC ? piece.readUInt32LE(offset) : 0;
		if (flags & PHONETIC) offset += 4;
		texts.push(readText(length, isWide(flags)));
		skip(formattingSize + phoneticSize);
	}
	return texts;
}

function isWide(flags: number): boolean {
	return (flags & WIDE) !== 0;
}

function characterText(bytes: Buffer, start: number, characters: number, wide: boolean): string {
	return wide
		? bytes.toString('utf16le', start, start + characters * 2)
		: bytes.toString('latin1', start, start + characters);
}
