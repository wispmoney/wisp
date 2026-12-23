import {ParseRefusal} from '../parse-result';
import {startsWith} from './sniff';

/** XLS: Office 97 to 2003 files, and encrypted later ones, are MS-CFB compound files with this signature. */
const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const SECTOR_SHIFTS = [9, 12];
const MINI_SECTOR_SIZE = 64;
const MINI_STREAM_CUTOFF = 4096;
const HEADER_FAT_LOCATIONS = {start: 76, end: 512};
const END_OF_CHAIN = 0xfffffffe;
const DIRECTORY_ENTRY_SIZE = 128;
const STREAM_OBJECT = 2;

type Sectors = {store: Buffer; firstOffset: number; size: number; next: Uint32Array};
type DirectoryEntry = {
	name: string;
	type: number;
	left: number;
	right: number;
	child: number;
	start: number;
	size: number;
};

export function isCompoundFile(bytes: Uint8Array): boolean {
	return startsWith(bytes, SIGNATURE);
}

/** XLS: a stream inside a storage belongs to another file, embedded in this one. */
export function readTopLevelStream(bytes: Uint8Array, name: string): Buffer | null {
	const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const sectors = fileSectors(file);
	const directory = readDirectory(readChain(sectors, file.readUInt32LE(48)));
	const stream = topLevelEntries(directory).find(
		(entry) => entry.type === STREAM_OBJECT && entry.name.toUpperCase() === name.toUpperCase(),
	);
	if (!stream) return null;
	const isMini = stream.size < MINI_STREAM_CUTOFF;
	return readChain(isMini ? miniSectors(file, sectors, directory[0]) : sectors, stream.start, stream.size);
}

function fileSectors(file: Buffer): Sectors {
	const shift = file.readUInt16LE(30);
	if (!SECTOR_SHIFTS.includes(shift)) throw new ParseRefusal('parse_failed');
	const size = 1 << shift;
	const sectors = {store: file, firstOffset: size, size};
	const fatSectors = fatLocations(file, sectors).map((location) => sectorAt(sectors, location, size));
	return {...sectors, next: sectorNumbers(Buffer.concat(fatSectors))};
}

function fatLocations(file: Buffer, sectors: Omit<Sectors, 'next'>): number[] {
	const count = file.readUInt32LE(44);
	if (count * sectors.size > file.length) throw new ParseRefusal('parse_failed');
	const locations = [...sectorNumbers(file.subarray(HEADER_FAT_LOCATIONS.start, HEADER_FAT_LOCATIONS.end))];
	let more = file.readUInt32LE(68);
	while (locations.length < count) {
		const listed = [...sectorNumbers(sectorAt(sectors, more, sectors.size))];
		more = listed.pop()!;
		locations.push(...listed);
	}
	return locations.slice(0, count);
}

function miniSectors(file: Buffer, sectors: Sectors, root: DirectoryEntry): Sectors {
	return {
		store: readChain(sectors, root.start, root.size),
		firstOffset: 0,
		size: MINI_SECTOR_SIZE,
		next: sectorNumbers(readChain(sectors, file.readUInt32LE(60))),
	};
}

function readChain(sectors: Sectors, start: number, length?: number): Buffer {
	const chain: number[] = [];
	for (let sector = start; sector !== END_OF_CHAIN; sector = sectors.next[sector]) {
		const loops = chain.length === sectors.next.length;
		if (loops || sector >= sectors.next.length) throw new ParseRefusal('parse_failed');
		chain.push(sector);
	}
	const wanted = length ?? chain.length * sectors.size;
	if (wanted > chain.length * sectors.size) throw new ParseRefusal('parse_failed');
	return Buffer.concat(
		chain
			.slice(0, Math.ceil(wanted / sectors.size))
			.map((sector, index) => sectorAt(sectors, sector, Math.min(sectors.size, wanted - index * sectors.size))),
	);
}

function sectorAt({store, firstOffset, size}: Omit<Sectors, 'next'>, sector: number, length: number): Buffer {
	const start = firstOffset + sector * size;
	if (start + length > store.length) throw new ParseRefusal('parse_failed');
	return store.subarray(start, start + length);
}

function sectorNumbers(bytes: Buffer): Uint32Array {
	return Uint32Array.from({length: Math.floor(bytes.length / 4)}, (_, index) => bytes.readUInt32LE(index * 4));
}

function readDirectory(bytes: Buffer): DirectoryEntry[] {
	return Array.from({length: bytes.length / DIRECTORY_ENTRY_SIZE}, (_, index) => {
		const entry = bytes.subarray(index * DIRECTORY_ENTRY_SIZE, (index + 1) * DIRECTORY_ENTRY_SIZE);
		return {
			name: entry.toString('utf16le', 0, Math.max(0, Math.min(entry.readUInt16LE(64), 64) - 2)),
			type: entry[66],
			left: entry.readUInt32LE(68),
			right: entry.readUInt32LE(72),
			child: entry.readUInt32LE(76),
			start: entry.readUInt32LE(116),
			// XLS: old writers leave the size's upper four bytes unset (MS-CFB 2.6.3).
			size: entry.readUInt32LE(120),
		};
	});
}

function topLevelEntries(directory: readonly DirectoryEntry[]): DirectoryEntry[] {
	const found = new Set<DirectoryEntry>();
	const waiting = [directory[0]?.child];
	while (waiting.length > 0) {
		const entry = directory[waiting.pop()!];
		if (!entry || found.has(entry)) continue;
		found.add(entry);
		waiting.push(entry.left, entry.right);
	}
	return [...found];
}
