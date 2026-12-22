import {generateKeyPairSync} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';

const PRIVATE_KEY = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
	publicKeyEncoding: {type: 'spki', format: 'pem'},
}).privateKey;

export function enableBankingClient() {
	const values: Record<string, string> = {
		ENABLE_BANKING_API_URL: 'https://api.example.test',
		ENABLE_BANKING_APPLICATION_ID: 'application-id',
		ENABLE_BANKING_PRIVATE_KEY_B64: Buffer.from(PRIVATE_KEY).toString('base64'),
	};
	const config = {get: (key: string) => values[key]} as unknown as ConfigurationService;
	return {client: new EnableBankingClient(config), fetchMock: jest.spyOn(globalThis, 'fetch')};
}
