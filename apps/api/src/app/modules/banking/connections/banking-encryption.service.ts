import {Injectable} from '@nestjs/common';

import {ConfigurationService} from '@core/config/config.service';
import {AES_256_KEY_LENGTH, decryptAes256Gcm, encryptAes256Gcm} from '@core/crypto/aes-256-gcm';

import {BankingEncryptionError} from '../errors/banking-encryption.error';

@Injectable()
export class BankingEncryptionService {
	private readonly key: Buffer;

	constructor(config: ConfigurationService) {
		const key = Buffer.from(config.get('BANKING_SESSION_ENCRYPTION_KEY_B64'), 'base64');

		if (key.length !== AES_256_KEY_LENGTH) {
			throw new BankingEncryptionError('invalid_configuration');
		}

		this.key = key;
	}

	encrypt(value: string): string {
		try {
			return encryptAes256Gcm(this.key, value);
		} catch {
			throw new BankingEncryptionError('encryption_failed');
		}
	}

	decrypt(value: string): string {
		try {
			return decryptAes256Gcm(this.key, value);
		} catch {
			throw new BankingEncryptionError('invalid_ciphertext');
		}
	}
}
