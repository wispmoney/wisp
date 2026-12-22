import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {ConfigurationService} from '@core/config/config.service';

import {EnableBankingClient} from './enable-banking.client';

describe('EnableBankingClient', () => {
	let client: EnableBankingClient;
	let fetchMock: jest.SpyInstance;

	beforeEach(() => {
		const values: Record<string, string> = {
			ENABLE_BANKING_API_URL: 'https://api.example.test',
			ENABLE_BANKING_APPLICATION_ID: 'application-id',
			ENABLE_BANKING_PRIVATE_KEY_B64: Buffer.from('test-key').toString('base64'),
		};
		const config = {
			get: (key: string) => values[key],
		} as unknown as ConfigurationService;
		client = new EnableBankingClient(config);
		jest.spyOn(client as unknown as {createJwt: () => string}, 'createJwt').mockReturnValue('test.jwt');
		fetchMock = jest.spyOn(globalThis, 'fetch');
	});

	it('does not initialize or call the provider when banking integration is disabled', async () => {
		const values: Record<string, string | boolean | undefined> = {
			BANKING_INTEGRATION_ENABLED: false,
			ENABLE_BANKING_API_URL: 'https://disabled.invalid',
			ENABLE_BANKING_APPLICATION_ID: 'disabled',
		};
		const disabledConfig = {
			get: (key: string) => values[key],
		} as unknown as ConfigurationService;

		expect(() => new EnableBankingClient(disabledConfig)).not.toThrow();
		const disabledClient = new EnableBankingClient(disabledConfig);

		await expect(disabledClient.getAspsps()).rejects.toMatchObject({code: 'banking_integration_disabled'});
		expect(fetchMock).not.toHaveBeenCalled();
	});

	afterEach(() => {
		fetchMock.mockRestore();
	});

	it('does not load the provider private key when banking integration is disabled', () => {
		const config = {
			get: (key: string) => {
				if (key === 'BANKING_INTEGRATION_ENABLED') return false;
				if (key === 'ENABLE_BANKING_PRIVATE_KEY_PATH' || key === 'ENABLE_BANKING_PRIVATE_KEY_B64') {
					throw new Error('provider private key must not be read');
				}
				return {
					ENABLE_BANKING_API_URL: 'https://api.example.test',
					ENABLE_BANKING_APPLICATION_ID: 'application-id',
				}[key];
			},
		} as unknown as ConfigurationService;

		expect(() => new EnableBankingClient(config)).not.toThrow();
	});

	it('reuses a JWT while it remains valid', () => {
		const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
		const values: Record<string, string> = {
			ENABLE_BANKING_API_URL: 'https://api.example.test',
			ENABLE_BANKING_APPLICATION_ID: 'application-id',
			ENABLE_BANKING_PRIVATE_KEY_B64: Buffer.from(
				privateKey.export({type: 'pkcs8', format: 'pem'}).toString(),
			).toString('base64'),
		};
		const config = {
			get: (key: string) => values[key],
		} as unknown as ConfigurationService;
		const jwtClient = new EnableBankingClient(config);
		const createJwt = (jwtClient as unknown as {createJwt: () => string}).createJwt.bind(jwtClient);
		const now = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

		try {
			const firstToken = createJwt();
			now.mockReturnValue(1_700_000_001_000);

			expect(createJwt()).toBe(firstToken);
		} finally {
			now.mockRestore();
		}
	});

	it('loads the signing key from a configured file path', () => {
		const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
		const directory = mkdtempSync(join(tmpdir(), 'wisp-enable-banking-'));
		const privateKeyPath = join(directory, 'private.key');
		writeFileSync(privateKeyPath, privateKey.export({type: 'pkcs8', format: 'pem'}));

		const values: Record<string, string | undefined> = {
			ENABLE_BANKING_API_URL: 'https://api.example.test',
			ENABLE_BANKING_APPLICATION_ID: 'application-id',
			ENABLE_BANKING_PRIVATE_KEY_PATH: privateKeyPath,
		};
		const config = {
			get: (key: string) => values[key],
		} as unknown as ConfigurationService;
		const jwtClient = new EnableBankingClient(config);
		const createJwt = (jwtClient as unknown as {createJwt: () => string}).createJwt.bind(jwtClient);

		try {
			expect(createJwt().split('.')).toHaveLength(3);
		} finally {
			rmSync(directory, {recursive: true, force: true});
		}
	});

	it('starts authorization with the required provider access and redirect details', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({url: 'https://auth.example.test/start', authorization_id: 'authorization-id'}),
				{
					status: 200,
					headers: {'content-type': 'application/json'},
				},
			),
		);

		await expect(
			client.startAuthorization({
				state: 'state-value',
				redirectUrl: 'https://app.example.test/bank-connections/callback',
				psuId: 'psu-id',
				aspsp: {name: 'Nordea', country: 'FI'},
				validUntil: '2030-01-01T00:00:00.000Z',
			}),
		).resolves.toEqual({url: 'https://auth.example.test/start', authorizationId: 'authorization-id'});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
		const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
		expect(requestUrl.pathname).toBe('/auth');
		expect(requestInit.method).toBe('POST');
		expect(requestInit.headers).toEqual(
			expect.objectContaining({
				Accept: 'application/json',
				'Content-Type': 'application/json',
				Authorization: 'Bearer test.jwt',
			}),
		);
		expect(JSON.parse(String(requestInit.body))).toEqual({
			access: {balances: true, transactions: true, valid_until: '2030-01-01T00:00:00.000Z'},
			aspsp: {name: 'Nordea', country: 'FI'},
			state: 'state-value',
			redirect_url: 'https://app.example.test/bank-connections/callback',
			psu_type: 'personal',
			psu_id: 'psu-id',
		});
	});

	it('maps an authorization session and its provider accounts', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					session_id: 'session-id',
					access: {valid_until: '2030-01-01T00:00:00.000Z'},
					aspsp: {name: 'Nordea', country: 'FI'},
					accounts: [
						{
							uid: 'account-id',
							identification_hash: 'account-hash',
							name: 'Main account',
							details: 'Everyday spending',
							currency: 'EUR',
							cash_account_type: 'CACC',
							usage: 'PRIV',
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.createSession('provider-code')).resolves.toEqual({
			sessionId: 'session-id',
			consentValidUntil: '2030-01-01T00:00:00.000Z',
			aspsp: {name: 'Nordea', country: 'FI'},
			accounts: [
				{
					uid: 'account-id',
					identificationHash: 'account-hash',
					name: 'Main account',
					details: 'Everyday spending',
					currency: 'EUR',
					cashAccountType: 'CACC',
					usage: 'PRIV',
				},
			],
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
		const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
		expect(requestUrl.pathname).toBe('/sessions');
		expect(requestInit.method).toBe('POST');
		expect(JSON.parse(String(requestInit.body))).toEqual({code: 'provider-code'});
	});

	it.each([
		{name: 'a valid account IBAN', accountId: {iban: 'nl91 abna 0417 1643 00'}, expected: 'NL91ABNA0417164300'},
		{name: 'an invalid account IBAN', accountId: {iban: 'NL91ABNA0417164301'}, expected: undefined},
		{name: 'a missing account identifier', accountId: undefined, expected: undefined},
	])('maps $name from the session account', async ({accountId, expected}) => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					session_id: 'session-id',
					access: {valid_until: '2030-01-01T00:00:00.000Z'},
					aspsp: {name: 'Example Bank', country: 'NL'},
					accounts: [
						{
							uid: 'account-id',
							identification_hash: 'account-hash',
							currency: 'EUR',
							account_id: accountId,
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		const session = await client.createSession('provider-code');

		expect(session.accounts[0].iban).toBe(expected);
	});

	it('requests ASPSPs for personal account-information access', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					aspsps: [
						{
							name: 'Nordea',
							country: 'FI',
							logo: 'https://enablebanking.com/brands/FI/Nordea/',
							maximum_consent_validity: 86_400,
							required_psu_headers: ['Psu-Ip-Address', 'Psu-User-Agent'],
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.getAspsps('FI')).resolves.toEqual([
			{
				name: 'Nordea',
				country: 'FI',
				logoUrl: 'https://enablebanking.com/brands/FI/Nordea/',
				maximumConsentValiditySeconds: 86_400,
				requiredPsuHeaders: ['Psu-Ip-Address', 'Psu-User-Agent'],
			},
		]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
		expect(requestUrl.pathname).toBe('/aspsps');
		expect(requestUrl.searchParams.get('country')).toBe('FI');
		expect(requestUrl.searchParams.get('psu_type')).toBe('personal');
		expect(requestUrl.searchParams.get('service')).toBe('AIS');
	});

	it.each(['Psu-Ip-Address', [null], [''], ['   ']])(
		'rejects malformed required PSU header metadata %j',
		async (requiredPsuHeaders) => {
			fetchMock.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						aspsps: [
							{
								name: 'Example Bank',
								country: 'FI',
								maximum_consent_validity: 86_400,
								required_psu_headers: requiredPsuHeaders,
							},
						],
					}),
					{status: 200},
				),
			);
			await expect(client.getAspsps('FI')).rejects.toMatchObject({code: 'invalid_provider_response'});
		},
	);

	it('requests the full supported ASPSP catalog without a country filter', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					aspsps: [
						{name: 'ABN AMRO', country: 'NL', maximum_consent_validity: 86_400},
						{name: 'Revolut', country: 'NL', maximum_consent_validity: 86_400},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.getAspsps()).resolves.toEqual([
			{name: 'ABN AMRO', country: 'NL', maximumConsentValiditySeconds: 86_400},
			{name: 'Revolut', country: 'NL', maximumConsentValiditySeconds: 86_400},
		]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
		expect(requestUrl.pathname).toBe('/aspsps');
		expect(requestUrl.searchParams.has('country')).toBe(false);
		expect(requestUrl.searchParams.get('psu_type')).toBe('personal');
		expect(requestUrl.searchParams.get('service')).toBe('AIS');
	});

	it('falls back to country-only discovery when a provider does not support filters', async () => {
		fetchMock
			.mockResolvedValueOnce(
				new Response(JSON.stringify({error: 'WRONG_REQUEST_PARAMETERS'}), {
					status: 400,
					headers: {'content-type': 'application/json'},
				}),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						aspsps: [{name: 'Nordea', country: 'FI', maximum_consent_validity: 86_400}],
					}),
					{status: 200, headers: {'content-type': 'application/json'}},
				),
			);

		await expect(client.getAspsps('FI')).resolves.toEqual([
			{name: 'Nordea', country: 'FI', maximumConsentValiditySeconds: 86_400},
		]);

		expect(fetchMock).toHaveBeenCalledTimes(2);
		const filteredUrl = new URL(String(fetchMock.mock.calls[0][0]));
		expect(filteredUrl.searchParams.get('country')).toBe('FI');
		expect(filteredUrl.searchParams.get('psu_type')).toBe('personal');
		expect(filteredUrl.searchParams.get('service')).toBe('AIS');

		const fallbackUrl = new URL(String(fetchMock.mock.calls[1][0]));
		expect(fallbackUrl.pathname).toBe('/aspsps');
		expect(fallbackUrl.searchParams.get('country')).toBe('FI');
		expect(fallbackUrl.searchParams.has('psu_type')).toBe(false);
		expect(fallbackUrl.searchParams.has('service')).toBe(false);
	});

	it('does not fall back for non-filter provider errors', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({error: 'provider_unavailable'}), {
				status: 503,
				headers: {'content-type': 'application/json'},
			}),
		);

		await expect(client.getAspsps('FI')).rejects.toMatchObject({
			code: 'provider_unavailable',
			providerStatus: 503,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not fall back for unrelated client errors', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({error: 'invalid_country'}), {
				status: 400,
				headers: {'content-type': 'application/json'},
			}),
		);

		await expect(client.getAspsps('FI')).rejects.toMatchObject({
			code: 'invalid_country',
			providerStatus: 400,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('captures the provider retry delay for rate-limited responses', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({error: 'ASPSP_RATE_LIMIT_EXCEEDED'}), {
				status: 429,
				headers: {'content-type': 'application/json', 'retry-after': '17'},
			}),
		);

		await expect(client.getAccountBalances('account-id')).rejects.toMatchObject({
			code: 'ASPSP_RATE_LIMIT_EXCEEDED',
			providerStatus: 429,
			retryAfterSeconds: 17,
		});
	});

	it('captures Retry-After for a non-429 rate-limit response', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({error: 'ASPSP_RATE_LIMIT_EXCEEDED'}), {
				status: 400,
				headers: {'content-type': 'application/json', 'retry-after': '23'},
			}),
		);

		await expect(client.getAccountBalances('account-id')).rejects.toMatchObject({
			code: 'ASPSP_RATE_LIMIT_EXCEEDED',
			providerStatus: 400,
			retryAfterSeconds: 23,
		});
	});

	it('ignores an unsafe numeric Retry-After value but records that one was sent', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({error: 'ASPSP_RATE_LIMIT_EXCEEDED'}), {
				status: 400,
				headers: {'content-type': 'application/json', 'retry-after': '999999999999999999999999'},
			}),
		);

		await expect(client.getAccountBalances('account-id')).rejects.toMatchObject({
			code: 'ASPSP_RATE_LIMIT_EXCEEDED',
			retryAfterSeconds: undefined,
			retryAfterPresent: true,
		});
	});
	it('propagates an error from the country-only fallback', async () => {
		fetchMock
			.mockResolvedValueOnce(
				new Response(JSON.stringify({error: 'WRONG_REQUEST_PARAMETERS'}), {
					status: 422,
					headers: {'content-type': 'application/json'},
				}),
			)
			.mockResolvedValueOnce(
				new Response(JSON.stringify({error: 'provider_unavailable'}), {
					status: 503,
					headers: {'content-type': 'application/json'},
				}),
			);

		await expect(client.getAspsps('FI')).rejects.toMatchObject({
			code: 'provider_unavailable',
			providerStatus: 503,
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('maps the authoritative account IDs from a session response', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					status: 'AUTHORIZED',
					accounts: ['account-1', 'account-2'],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.getSessionAccounts('session-id')).resolves.toEqual({
			status: 'AUTHORIZED',
			accountIds: ['account-1', 'account-2'],
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
		expect(requestUrl.pathname).toBe('/sessions/session-id');
	});

	it.each([
		['umlaut', 'S\u00fcdbahnhof Store'],
		['acute accent', 'Caf\u00e9 Central'],
		['circumflex', 'Cr\u00eaperie Belle'],
		['capital diacritic start', '\u00cele River Transit'],
		['grave accent', 'D\u00e9p\u00f4t Goods'],
		['middle dot', 'G\u00b7Roast Coffee'],
	])('decodes valid UTF-8 bodies regardless of a legacy declared charset (%s)', async (_case, merchant) => {
		// Enable Banking: some feeds declare iso-8859-1 while emitting UTF-8 bytes.
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					transactions: [
						{
							transaction_id: 'multi-byte-1',
							transaction_amount: {currency: 'EUR', amount: '1.00'},
							credit_debit_indicator: 'DBIT',
							note: merchant,
							creditor: {name: merchant},
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json; charset=iso-8859-1'}},
			),
		);

		const {transactions} = await client.getAccountTransactions('account-id', {strategy: 'default'});

		expect(transactions).toEqual([expect.objectContaining({description: merchant, counterpartyName: merchant})]);
	});

	it('decodes legacy single-byte bodies with the declared charset', async () => {
		const body = JSON.stringify({
			transactions: [
				{
					transaction_id: 'declared-single-byte-1',
					transaction_amount: {currency: 'EUR', amount: '1.00'},
					credit_debit_indicator: 'DBIT',
					note: 'Grote Caf\u00e9 Ex\u00e6mple',
				},
			],
		});
		const bytes = Buffer.from(body, 'latin1') as unknown as ArrayBuffer;
		fetchMock.mockResolvedValueOnce(
			new Response(bytes, {status: 200, headers: {'content-type': 'application/json; charset=latin-1'}}),
		);

		const {transactions} = await client.getAccountTransactions('account-id', {strategy: 'default'});

		expect(transactions).toEqual([expect.objectContaining({description: 'Grote Café Exæmple'})]);
	});

	it('decodes legacy single-byte bodies without a charset declaration as windows-1252', async () => {
		const body = JSON.stringify({
			transactions: [
				{
					transaction_id: 'undeclared-single-byte-1',
					transaction_amount: {currency: 'EUR', amount: '1.00'},
					credit_debit_indicator: 'DBIT',
					note: 'Grote Caf\u00e9 Ex\u00e6mple',
				},
			],
		});
		const bytes = Buffer.from(body, 'latin1') as unknown as ArrayBuffer;
		fetchMock.mockResolvedValueOnce(
			new Response(bytes, {status: 200, headers: {'content-type': 'application/json'}}),
		);

		const {transactions} = await client.getAccountTransactions('account-id', {strategy: 'default'});

		expect(transactions).toEqual([expect.objectContaining({description: 'Grote Café Exæmple'})]);
	});

	it.each([
		['missing status', {accounts: ['account-1']}],
		['missing accounts', {status: 'AUTHORIZED'}],
		['non-string account ID', {status: 'AUTHORIZED', accounts: ['account-1', 2]}],
	])('rejects an incomplete session account response (%s)', async (_case, response) => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(response), {
				status: 200,
				headers: {'content-type': 'application/json'},
			}),
		);

		await expect(client.getSessionAccounts('session-id')).rejects.toMatchObject({
			code: 'invalid_provider_response',
		});
	});
});
