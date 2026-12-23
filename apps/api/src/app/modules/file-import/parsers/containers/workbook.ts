import {type WorkbookSheet} from './workbook-sheet';
import {isXlsx, readFirstSheet} from './xlsx';
import {isZip} from './zip-reader';

type WorkbookReader = {opens: (bytes: Uint8Array) => boolean; read: (bytes: Uint8Array) => WorkbookSheet};

const WORKBOOK_READERS: readonly WorkbookReader[] = [
	{opens: (bytes) => isZip(bytes) && isXlsx(bytes), read: readFirstSheet},
];

export function readWorkbook(bytes: Uint8Array): WorkbookSheet | null {
	return WORKBOOK_READERS.find(({opens}) => opens(bytes))?.read(bytes) ?? null;
}
