/** ZIP: record signatures, flags and compression methods, as PKWARE's APPNOTE defines them. */
export const LOCAL_FILE_HEADER = 0x04034b50;
export const CENTRAL_DIRECTORY_HEADER = 0x02014b50;
export const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
export const STORED = 0;
export const DEFLATED = 8;
export const UTF8_NAME_FLAG = 0x800;
