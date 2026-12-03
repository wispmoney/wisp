import {promisify} from 'node:util';
import {crc32, deflateRaw} from 'node:zlib';

import {
	CENTRAL_DIRECTORY_HEADER,
	DEFLATED,
	END_OF_CENTRAL_DIRECTORY,
	LOCAL_FILE_HEADER,
	UTF8_NAME_FLAG,
} from '@modules/file-import/parsers/zip-format';

const deflate = promisify(deflateRaw);
const VERSION = 20;

export type ZipEntry = {name: string; content: Buffer; modifiedAt: Date};

/** A zip archive of the entries, each deflated. Sizes stay under 4 GB, so no Zip64 records are written. */
export async function writeZip(entries: readonly ZipEntry[]): Promise<Buffer> {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const {name, content, modifiedAt} of entries) {
		const nameBytes = Buffer.from(name, 'utf8');
		const compressed = await deflate(content);
		const checksum = crc32(content);
		const [time, date] = dosDateTime(modifiedAt);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(LOCAL_FILE_HEADER, 0);
		local.writeUInt16LE(VERSION, 4);
		local.writeUInt16LE(UTF8_NAME_FLAG, 6);
		local.writeUInt16LE(DEFLATED, 8);
		local.writeUInt16LE(time, 10);
		local.writeUInt16LE(date, 12);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(content.length, 22);
		local.writeUInt16LE(nameBytes.length, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, nameBytes, compressed);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(CENTRAL_DIRECTORY_HEADER, 0);
		central.writeUInt16LE(VERSION, 4);
		central.writeUInt16LE(VERSION, 6);
		central.writeUInt16LE(UTF8_NAME_FLAG, 8);
		central.writeUInt16LE(DEFLATED, 10);
		central.writeUInt16LE(time, 12);
		central.writeUInt16LE(date, 14);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(compressed.length, 20);
		central.writeUInt32LE(content.length, 24);
		central.writeUInt16LE(nameBytes.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, nameBytes);

		offset += local.length + nameBytes.length + compressed.length;
	}
	const directory = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, directory, end]);
}

/** MS-DOS time and date fields, in UTC, which zip readers show as written. */
function dosDateTime(value: Date): [number, number] {
	const time = (value.getUTCHours() << 11) | (value.getUTCMinutes() << 5) | Math.floor(value.getUTCSeconds() / 2);
	const date = ((value.getUTCFullYear() - 1980) << 9) | ((value.getUTCMonth() + 1) << 5) | value.getUTCDate();
	return [time, date];
}
