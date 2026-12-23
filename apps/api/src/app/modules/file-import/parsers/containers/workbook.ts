import {isCompoundFile} from './compound-file';
import {isWebPage, readWebPageTable} from './web-page-table';
import {type WorkbookSheet} from './workbook-sheet';
import {readXls} from './xls';
import {isXlsx, readFirstSheet} from './xlsx';
import {isZip} from './zip-reader';

type WorkbookReader = {opens: (bytes: Uint8Array) => boolean; read: (bytes: Uint8Array) => WorkbookSheet};

const WORKBOOK_READERS: readonly WorkbookReader[] = [
	{opens: (bytes) => isZip(bytes) && isXlsx(bytes), read: readFirstSheet},
	{opens: isCompoundFile, read: readXls},
	{opens: isWebPage, read: readWebPageTable},
];

export function isWorkbook(bytes: Uint8Array): boolean {
	return readerOf(bytes) !== undefined;
}

export function readWorkbook(bytes: Uint8Array): WorkbookSheet | null {
	return readerOf(bytes)?.read(bytes) ?? null;
}

function readerOf(bytes: Uint8Array): WorkbookReader | undefined {
	return WORKBOOK_READERS.find(({opens}) => opens(bytes));
}
