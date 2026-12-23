import {promisify} from 'node:util';
import {crc32, deflateRaw} from 'node:zlib';

import {
	CENTRAL_DIRECTORY_HEADER,
	DEFLATED,
	END_OF_CENTRAL_DIRECTORY,
	LOCAL_FILE_HEADER,
	UTF8_NAME_FLAG,
} from '@modules/file-import/parsers/containers/zip-format';

const deflate = promisify(deflateRaw);
const VERSION = 20;

export type ZipEntry = {name: string; content: Buffer; modifiedAt: Date};

// ZIP: archives under 4 GB need no Zip64 records.
export async function writeZip(entries: readonly ZipEntry[]): Promise<Buffer> {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const {name, content, modifiedAt} of entries) {
		const nameBytes = Buffer.from(name, 'utf8');
		const compressed = await deflate(content);
		const checksum = crc32(content);
		const [time, date] = dosDateTime(modifiedAt);

		const sharedFields = Buffer.alloc(24);
		sharedFields.writeUInt16LE(VERSION, 0);
		sharedFields.writeUInt16LE(UTF8_NAME_FLAG, 2);
		sharedFields.writeUInt16LE(DEFLATED, 4);
		sharedFields.writeUInt16LE(time, 6);
		sharedFields.writeUInt16LE(date, 8);
		sharedFields.writeUInt32LE(checksum, 10);
		sharedFields.writeUInt32LE(compressed.length, 14);
		sharedFields.writeUInt32LE(content.length, 18);
		sharedFields.writeUInt16LE(nameBytes.length, 22);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(LOCAL_FILE_HEADER, 0);
		sharedFields.copy(local, 4);
		locals.push(local, nameBytes, compressed);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(CENTRAL_DIRECTORY_HEADER, 0);
		central.writeUInt16LE(VERSION, 4);
		sharedFields.copy(central, 6);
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

// ZIP: MS-DOS time and date fields carry no zone, and readers show them as written.
function dosDateTime(value: Date): [number, number] {
	const time = (value.getUTCHours() << 11) | (value.getUTCMinutes() << 5) | Math.floor(value.getUTCSeconds() / 2);
	const date = ((value.getUTCFullYear() - 1980) << 9) | ((value.getUTCMonth() + 1) << 5) | value.getUTCDate();
	return [time, date];
}
