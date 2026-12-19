import {AES_256_KEY_LENGTH, decryptAes256Gcm, encryptAes256Gcm} from './aes-256-gcm';

const key = Buffer.alloc(AES_256_KEY_LENGTH, 7);
const storedValue = 'AQEBAQEBAQEBAQEBjQ5ZmyOwIKBSCpoTR22MLhOZ6Nrg04kjorG_UxVD';

describe('AES-256-GCM stored values', () => {
	it('decrypts a value stored in the fixed format', () => {
		expect(decryptAes256Gcm(key, storedValue)).toBe('example-secret');
	});

	it.each(['example-secret', ''])(
		'stores %p as a 12-byte IV, a 16-byte auth tag and the ciphertext as base64url',
		(value) => {
			const stored = encryptAes256Gcm(key, value);

			expect(stored).toMatch(/^[A-Za-z0-9_-]+$/);
			expect(Buffer.from(stored, 'base64url')).toHaveLength(12 + 16 + Buffer.byteLength(value));
			expect(decryptAes256Gcm(key, stored)).toBe(value);
		},
	);

	it('refuses a payload shorter than the IV and auth tag', () => {
		const truncated = Buffer.from(encryptAes256Gcm(key, ''), 'base64url').subarray(0, 12 + 16 - 1);

		expect(() => decryptAes256Gcm(key, truncated.toString('base64url'))).toThrow('short_ciphertext');
	});
});
