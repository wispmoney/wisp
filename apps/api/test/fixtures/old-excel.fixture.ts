import {OLD_EXCEL} from '../utils/layout-answers';

/** XLS: numbers are little-endian; a record starts with its type and length, a cell's data with its row and column. */
export function replaceBytes(file: Buffer, from: string, to: string): Buffer {
	const [wanted, replacement] = [from, to].map((hex) => Buffer.from(hex.replaceAll(' ', ''), 'hex'));
	const start = file.indexOf(wanted);
	if (start === -1 || file.includes(wanted, start + 1)) throw new Error(`${from} is not in the file exactly once`);
	if (wanted.length !== replacement.length) throw new Error(`${to} is not as long as ${from}`);
	const changed = Buffer.from(file);
	replacement.copy(changed, start);
	return changed;
}

/** XLS: a FILEPASS record means the records after it are encrypted; it takes the place of one readers skip. */
export const PASSWORD_PROTECTED_XLS = replaceBytes(OLD_EXCEL.bankinterCard, 'e100 0200 b004', '2f00 0200 b004');

const SECTOR = 512;
const SMALLEST_STREAM = 4096;
const END_OF_CHAIN = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
const NONE = 0xffffffff;

const WORKBOOK_START = Buffer.from('0908100000060500', 'hex');
const WORKSHEET_START = Buffer.from('0908100000061000', 'hex');
const RECORD_END = Buffer.from('0a000000', 'hex');

export function xlsOfNumbers(rows: number, columns: number): Buffer {
	const shortNumbers = Buffer.alloc(columns * 6 + 2);
	for (let column = 0; column < columns; column++) shortNumbers.writeInt32LE((column << 2) | 2, column * 6 + 2);
	shortNumbers.writeUInt16LE(columns - 1, shortNumbers.length - 2);
	return withCells(0x00bd, shortNumbers, rows, 1);
}

export function xlsRepeatingOneText(rows: number, columns: number): Buffer {
	const firstText = Buffer.alloc(6);
	return withCells(0x00fd, firstText, rows, columns);
}

function withCells(type: number, data: Buffer, rows: number, perRow: number): Buffer {
	const size = 8 + data.length;
	const cells = Buffer.alloc(rows * perRow * size);
	for (let index = 0; index < rows * perRow; index++) {
		cells.writeUInt16LE(type, index * size);
		cells.writeUInt16LE(size - 4, index * size + 2);
		cells.writeUInt16LE(Math.floor(index / perRow), index * size + 4);
		cells.writeUInt16LE(index % perRow, index * size + 6);
		data.copy(cells, index * size + 8);
	}
	return withSheet(cells);
}

export function createOldExcel(rows: ReadonlyArray<ReadonlyArray<string | number | null>>): Buffer {
	return withSheet(
		Buffer.concat(
			rows.flatMap((cells, row) =>
				cells.flatMap((value, column) => {
					if (value === null) return [];
					const text = typeof value === 'string';
					const start = Buffer.alloc(text ? 13 : 18);
					start.writeUInt16LE(text ? 0x0204 : 0x0203, 0);
					start.writeUInt16LE(row, 4);
					start.writeUInt16LE(column, 6);
					if (!text) {
						start.writeUInt16LE(14, 2);
						start.writeDoubleLE(value, 10);
						return [start];
					}
					start.writeUInt16LE(9 + value.length * 2, 2);
					start.writeUInt16LE(value.length, 10);
					start[12] = 1;
					return [start, Buffer.from(value, 'utf16le')];
				}),
			),
		),
	);
}

function withSheet(cells: Buffer): Buffer {
	const card = OLD_EXCEL.bankinterCard;
	const sheet = card.indexOf(WORKSHEET_START);
	const workbook = Buffer.concat([card.subarray(card.indexOf(WORKBOOK_START), sheet + 20), cells, RECORD_END]);
	return compoundFile(Buffer.concat([workbook, Buffer.alloc(Math.max(0, SMALLEST_STREAM - workbook.length))]));
}

/** XLS: the header names the first 109 FAT sectors; lists in sectors of their own name the rest. */
function compoundFile(stream: Buffer): Buffer {
	const streamSectors = Math.ceil(stream.length / SECTOR);
	let fatSectors = 1;
	let listSectors = 0;
	while (fatSectors * 128 < streamSectors + 1 + listSectors + fatSectors) {
		fatSectors++;
		listSectors = Math.ceil(Math.max(0, fatSectors - 109) / 127);
	}
	const directoryAt = streamSectors;
	const listsAt = directoryAt + 1;
	const fatAt = listsAt + listSectors;
	const fatLocations = Array.from({length: fatSectors}, (_, index) => fatAt + index);

	const header = Buffer.alloc(SECTOR);
	Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(header);
	header.writeUInt16LE(0x3e, 24);
	header.writeUInt16LE(3, 26);
	header.writeUInt16LE(0xfffe, 28);
	header.writeUInt16LE(9, 30);
	header.writeUInt16LE(6, 32);
	header.writeUInt32LE(fatSectors, 44);
	header.writeUInt32LE(directoryAt, 48);
	header.writeUInt32LE(SMALLEST_STREAM, 56);
	header.writeUInt32LE(END_OF_CHAIN, 60);
	header.writeUInt32LE(listSectors ? listsAt : END_OF_CHAIN, 68);
	header.writeUInt32LE(listSectors, 72);
	numbers(109, fatLocations.slice(0, 109)).copy(header, 76);
	const lists = Array.from({length: listSectors}, (_, index) =>
		numbers(128, [
			...padded(fatLocations.slice(109 + index * 127, 109 + (index + 1) * 127), 127),
			index + 1 < listSectors ? listsAt + index + 1 : END_OF_CHAIN,
		]),
	);
	const fat = numbers(fatSectors * 128, [
		...Array.from({length: streamSectors}, (_, index) => (index + 1 < streamSectors ? index + 1 : END_OF_CHAIN)),
		END_OF_CHAIN,
		...lists.map(() => END_OF_CHAIN - 2),
		...fatLocations.map(() => FAT_SECTOR),
	]);
	const directory = Buffer.concat([
		directoryEntry('Root Entry', 5, 1, END_OF_CHAIN, 0),
		directoryEntry('Workbook', 2, NONE, 0, stream.length),
		Buffer.alloc(SECTOR - 256),
	]);
	const padding = Buffer.alloc(streamSectors * SECTOR - stream.length);
	return Buffer.concat([header, stream, padding, directory, ...lists, fat]);
}

function directoryEntry(name: string, type: number, child: number, start: number, size: number): Buffer {
	const entry = Buffer.alloc(128);
	entry.write(name, 'utf16le');
	entry.writeUInt16LE(name.length * 2 + 2, 64);
	entry[66] = type;
	entry[67] = 1;
	entry.writeUInt32LE(NONE, 68);
	entry.writeUInt32LE(NONE, 72);
	entry.writeUInt32LE(child, 76);
	entry.writeUInt32LE(start, 116);
	entry.writeUInt32LE(size, 120);
	return entry;
}

function padded(values: readonly number[], length: number): number[] {
	return [...values, ...Array<number>(length - values.length).fill(NONE)];
}

function numbers(length: number, values: readonly number[]): Buffer {
	const bytes = Buffer.alloc(length * 4);
	padded(values, length).forEach((value, index) => bytes.writeUInt32LE(value, index * 4));
	return bytes;
}
