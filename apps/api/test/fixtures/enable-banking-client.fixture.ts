import {generateKeyPairSync} from 'node:crypto';

import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';

import {configurationWith} from './configuration.fixture';

const PRIVATE_KEY = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	privateKeyEncoding: {type: 'pkcs8', format: 'pem'},
	publicKeyEncoding: {type: 'spki', format: 'pem'},
}).privateKey;

export function enableBankingClient() {
	const config = configurationWith({
		ENABLE_BANKING_API_URL: 'https://api.example.test',
		ENABLE_BANKING_APPLICATION_ID: 'application-id',
		ENABLE_BANKING_PRIVATE_KEY_B64: Buffer.from(PRIVATE_KEY).toString('base64'),
	});
	return {client: new EnableBankingClient(config), fetchMock: jest.spyOn(globalThis, 'fetch')};
}
