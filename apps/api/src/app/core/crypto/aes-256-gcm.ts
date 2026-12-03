import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
export const AES_256_KEY_LENGTH = 32;

/** A stored value too short to hold any ciphertext after its IV and auth tag. */
export class ShortCiphertextError extends Error {
	constructor() {
		super('short_ciphertext');
		this.name = 'ShortCiphertextError';
	}
}

/**
 * `value` encrypted under `key`, as base64url of IV (12 bytes), auth tag (16 bytes) and ciphertext. Stored secrets use
 * this format, so it must not change.
 */
export function encryptAes256Gcm(key: Buffer, value: string): string {
	const iv = randomBytes(IV_LENGTH);
	const cipher = createCipheriv(ALGORITHM, key, iv);
	const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

/** Reads `encryptAes256Gcm` output; throws on a short payload, the wrong key or a changed value. */
export function decryptAes256Gcm(key: Buffer, value: string): string {
	const payload = Buffer.from(value, 'base64url');
	if (payload.length <= IV_LENGTH + AUTH_TAG_LENGTH) throw new ShortCiphertextError();
	const decipher = createDecipheriv(ALGORITHM, key, payload.subarray(0, IV_LENGTH));
	decipher.setAuthTag(payload.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH));
	return Buffer.concat([decipher.update(payload.subarray(IV_LENGTH + AUTH_TAG_LENGTH)), decipher.final()]).toString(
		'utf8',
	);
}
