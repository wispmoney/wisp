export const SNIFF_BYTES = 4096;
const UTF8_BYTE_ORDER_MARK_AS_LATIN1 = /^\u00ef\u00bb\u00bf/;

export function latin1HeadWithoutBom(bytes: Uint8Array, length = SNIFF_BYTES): string {
	return Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, length))
		.toString('latin1')
		.replace(UTF8_BYTE_ORDER_MARK_AS_LATIN1, '');
}

export function startsWith(bytes: Uint8Array, signature: Buffer): boolean {
	return (
		bytes.byteLength >= signature.length &&
		signature.equals(Buffer.from(bytes.buffer, bytes.byteOffset, signature.length))
	);
}
