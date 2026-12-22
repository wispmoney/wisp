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

	afterEach(() => {
		fetchMock.mockRestore();
	});

	it('maps account balances without retaining the provider response', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					balances: [
						{
							name: 'Available',
							balance_type: 'AVAILABLE',
							balance_amount: {currency: 'eur', amount: '12.34'},
							last_change_date_time: '2026-08-26T12:00:00Z',
							reference_date: '2026-08-26',
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.getAccountBalances('account-id')).resolves.toEqual([
			{
				name: 'Available',
				balanceType: 'AVAILABLE',
				amount: '12.34',
				currency: 'EUR',
				lastChangeDateTime: '2026-08-26T12:00:00Z',
				referenceDate: '2026-08-26',
				lastCommittedTransaction: undefined,
			},
		]);
	});

	it('serializes request-scoped PSU headers on session, balances and every transaction page without leaking to unattended calls', async () => {
		const psu = {ipAddress: '192.0.2.42', userAgent: 'ExampleBrowser/1.0'};
		const json = (body: unknown) => new Response(JSON.stringify(body), {status: 200});
		fetchMock
			.mockResolvedValueOnce(json({status: 'AUTHORIZED', accounts: ['account-id']}))
			.mockResolvedValueOnce(json({balances: []}))
			.mockResolvedValueOnce(json({transactions: [], continuation_key: 'empty-page'}))
			.mockResolvedValueOnce(json({transactions: [], continuation_key: 'last-page'}))
			.mockResolvedValueOnce(json({transactions: []}))
			.mockResolvedValueOnce(json({status: 'AUTHORIZED', accounts: ['account-id']}))
			.mockResolvedValueOnce(json({balances: []}))
			.mockResolvedValueOnce(json({transactions: []}));
		await client.getSessionAccounts('session-id', undefined, psu);
		await client.getAccountBalances('account-id', undefined, psu);
		await client.getAccountTransactions('account-id', {strategy: 'longest'}, undefined, psu);
		await client.getSessionAccounts('session-id');
		await client.getAccountBalances('account-id');
		await client.getAccountTransactions('account-id', {strategy: 'longest'});
		expect(fetchMock).toHaveBeenCalledTimes(8);
		for (const [, init] of fetchMock.mock.calls.slice(0, 5) as [string, RequestInit][]) {
			const headers = new Headers(init.headers);
			expect(headers.get('Psu-Ip-Address')).toBe('192.0.2.42');
			expect(headers.get('Psu-User-Agent')).toBe('ExampleBrowser/1.0');
		}
		for (const [, init] of fetchMock.mock.calls.slice(5) as [string, RequestInit][]) {
			const headers = new Headers(init.headers);
			expect([...headers.keys()].filter((key) => key.startsWith('psu-'))).toEqual([]);
		}
	});

	it('follows continuation keys while mapping transaction pages and counting unreadable rows', async () => {
		fetchMock
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						transactions: [
							{
								transaction_id: 'transaction-1',
								entry_reference: 'entry-1',
								transaction_amount: {currency: 'EUR', amount: '2.50'},
								credit_debit_indicator: ' dbit ',
								status: 'BOOK',
								transaction_date: '2026-08-24',
								booking_date: '2026-08-26',
								creditor: {
									name: 'Shop',
									postal_address: {
										town_name: 'Exampletown',
										country_sub_division: 'Example Region',
										country: 'NL',
										street_name: 'Private Street',
										building_number: '99',
										post_code: '9999 ZZ',
									},
								},
								debtor: {
									postal_address: {
										town_name: 'Account Holder Town',
										country_sub_division: 'Account Holder Region',
										country: 'BE',
									},
								},
								bank_transaction_code: {
									code: 'PMNT',
									sub_code: 'CARD',
									description: 'Card payment',
								},
								balance_after_transaction: {currency: 'EUR', amount: '100.50'},
								exchange_rate: {
									unit_currency: 'USD',
									exchange_rate: '0.9234',
									rate_type: 'SPOT',
									instructed_amount: {currency: 'USD', amount: '2.71'},
								},
								reference_number: 'reference-1',
								reference_number_schema: 'RF',
								remittance_information: ['Groceries'],
							},
							{transaction_id: 'transaction-without-amount', transaction_amount: {currency: 'EUR'}},
						],
						continuation_key: 'next-page',
					}),
					{status: 200, headers: {'content-type': 'application/json'}},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						transactions: [
							{
								transaction_id: 'transaction-2',
								transaction_amount: {currency: 'EUR', amount: '5.00'},
								credit_debit_indicator: 'CRDT',
								status: 'BOOK',
								value_date: '2026-08-25',
								creditor: {
									postal_address: {
										town_name: 'Creditor Town',
										country_sub_division: 'Creditor Region',
										country: 'DE',
									},
								},
								debtor: {
									name: 'Employer',
									postal_address: {
										town_name: 'Creditortown',
										country_sub_division: 'Credit Region',
										country: 'BE',
										street_name: 'Another Private Street',
										post_code: '1111 AA',
									},
								},
							},
							{transaction_id: 'transaction-without-currency', transaction_amount: {amount: '1.00'}},
							{
								transaction_id: 'transaction-without-direction',
								transaction_amount: {currency: 'EUR', amount: '3.00'},
							},
							{
								transaction_id: 'transaction-with-unknown-direction',
								transaction_amount: {currency: 'EUR', amount: '3.00'},
								credit_debit_indicator: 'UNKNOWN',
							},
						],
					}),
					{status: 200, headers: {'content-type': 'application/json'}},
				),
			);

		const {transactions, unparseableCount} = await client.getAccountTransactions('account-id', {
			strategy: 'longest',
		});

		expect(unparseableCount).toBe(4);
		expect(transactions).toEqual([
			expect.objectContaining({
				providerTransactionId: 'transaction-1',
				entryReference: 'entry-1',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				counterpartyName: 'Shop',
				counterpartyLocation: {
					city: 'Exampletown',
					region: 'Example Region',
					country: 'NL',
				},
				remittanceInformation: 'Groceries',
				transactionDate: '2026-08-24',
				bookingDate: '2026-08-26',
				valueDate: '2026-08-24',
				valueDateFilled: true,
				bankTransactionCode: 'PMNT',
				bankTransactionSubCode: 'CARD',
				bankTransactionDescription: 'Card payment',
				balanceAfterAmount: '100.50',
				balanceAfterCurrency: 'EUR',
				instructedAmount: '2.71',
				instructedCurrency: 'USD',
				exchangeRate: '0.9234',
				exchangeRateUnitCurrency: 'USD',
				exchangeRateType: 'SPOT',
				referenceNumber: 'reference-1',
				referenceNumberScheme: 'RF',
			}),
			expect.objectContaining({
				providerTransactionId: 'transaction-2',
				valueDate: '2026-08-25',
				currency: 'EUR',
				counterpartyName: 'Employer',
				counterpartyLocation: {
					city: 'Creditortown',
					region: 'Credit Region',
					country: 'BE',
				},
			}),
		]);
		expect(transactions[0]).not.toHaveProperty('bookingDateFilled');
		expect(transactions[1]).toMatchObject({bookingDate: undefined});
		expect(transactions[1]).not.toHaveProperty('valueDateFilled');
		expect(JSON.stringify(transactions)).not.toContain('Private Street');
		expect(JSON.stringify(transactions)).not.toContain('9999 ZZ');
		expect(JSON.stringify(transactions)).not.toContain('Another Private Street');
		expect(JSON.stringify(transactions)).not.toContain('1111 AA');
		expect(fetchMock).toHaveBeenCalledTimes(2);

		const firstUrl = new URL(String(fetchMock.mock.calls[0][0]));
		expect(firstUrl.pathname).toBe('/accounts/account-id/transactions');
		expect(firstUrl.searchParams.get('strategy')).toBe('longest');
		expect(firstUrl.searchParams.has('continuation_key')).toBe(false);

		const secondUrl = new URL(String(fetchMock.mock.calls[1][0]));
		expect(secondUrl.searchParams.get('continuation_key')).toBe('next-page');
	});

	it.each([
		{
			name: 'the creditor account IBAN for a debit',
			transaction: {
				credit_debit_indicator: 'DBIT',
				creditor_account: {iban: 'GB82 WEST 1234 5698 7654 32'},
				debtor_account: {iban: 'NL91ABNA0417164300'},
			},
			expected: 'GB82WEST12345698765432',
		},
		{
			name: 'the debtor account IBAN for a credit',
			transaction: {
				credit_debit_indicator: 'CRDT',
				creditor_account: {iban: 'NL91ABNA0417164300'},
				debtor_account: {iban: 'DE89370400440532013000'},
			},
			expected: 'DE89370400440532013000',
		},
		{
			name: 'nothing for an invalid account IBAN',
			transaction: {credit_debit_indicator: 'DBIT', creditor_account: {iban: 'GB82WEST12345698765433'}},
			expected: undefined,
		},
		{
			name: 'the SEPA description IBAN when the provider omits the counterparty account',
			transaction: {
				credit_debit_indicator: 'DBIT',
				remittance_information: ['SEPA Overboeking IBAN: GB82WEST12345698765432 BIC: TESTGB2L Naam: Example'],
			},
			expected: 'GB82WEST12345698765432',
		},
		{
			name: 'nothing when no IBAN is present',
			transaction: {credit_debit_indicator: 'DBIT', remittance_information: ['Groceries']},
			expected: undefined,
		},
	])('maps $name as the counterparty IBAN', async ({transaction, expected}) => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					transactions: [
						{
							transaction_id: 'transaction-iban',
							transaction_amount: {currency: 'EUR', amount: '10.00'},
							status: 'BOOK',
							booking_date: '2026-08-26',
							...transaction,
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		const {
			transactions: [mappedTransaction],
		} = await client.getAccountTransactions('account-id', {strategy: 'longest'});

		expect(mappedTransaction.counterpartyIban).toBe(expected);
	});

	it('leaves the counterparty empty when the party the direction names is missing', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					transactions: [
						{
							transaction_id: 'debit-missing-creditor',
							transaction_amount: {currency: 'EUR', amount: '1.00'},
							credit_debit_indicator: 'DBIT',
							debtor: {
								name: 'Account Holder Example',
								postal_address: {
									town_name: 'Account Holder Town',
									country_sub_division: 'Account Holder Region',
									country: 'BE',
								},
							},
						},
						{
							transaction_id: 'credit-missing-debtor',
							transaction_amount: {currency: 'EUR', amount: '2.00'},
							credit_debit_indicator: 'CRDT',
							creditor: {
								name: 'Account Holder Example',
								postal_address: {
									town_name: 'Creditor Town',
									country_sub_division: 'Creditor Region',
									country: 'DE',
								},
							},
							bank_transaction_code: {code: 'RCDT', description: 'Example incoming transfer'},
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		const {transactions} = await client.getAccountTransactions('account-id', {strategy: 'default'});

		// apps/api/docs/banking-invariants.md, "Provider field normalization": the other party may be the account holder.
		expect(transactions.map(({description}) => description)).toEqual([undefined, 'Example incoming transfer']);
		for (const transaction of transactions) {
			expect(transaction.counterpartyName).toBeUndefined();
			expect(transaction).not.toHaveProperty('counterpartyLocation');
		}
	});

	it('cancels pagination before dispatching another PSU request', async () => {
		const controller = new AbortController();
		fetchMock.mockResolvedValue(new Response(JSON.stringify({transactions: []}), {status: 200}));
		fetchMock.mockImplementationOnce(async () => {
			controller.abort();
			return new Response(JSON.stringify({transactions: [], continuation_key: 'next-page'}), {status: 200});
		});
		await expect(
			client.getAccountTransactions('account-id', {strategy: 'longest'}, controller.signal, {
				ipAddress: '192.0.2.42',
				userAgent: 'ExampleBrowser/1.0',
			}),
		).rejects.toMatchObject({code: 'provider_unreachable'});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('fails a later transaction page with the rows of the pages before it', async () => {
		const row = {transaction_amount: {amount: '4.00', currency: 'EUR'}, credit_debit_indicator: 'DBIT'};
		fetchMock
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({transactions: [row, {transaction_amount: {}}], continuation_key: 'page-2'}),
					{
						status: 200,
					},
				),
			)
			.mockResolvedValueOnce(new Response(JSON.stringify({error: 'ASPSP_ERROR'}), {status: 503}));

		const failure = await client
			.getAccountTransactions('account-id', {strategy: 'longest'})
			.catch((error: unknown) => error);

		expect(failure).toMatchObject({
			code: 'ASPSP_ERROR',
			providerStatus: 503,
			partialTransactions: {transactions: [expect.objectContaining({amount: '4.00'})], unparseableCount: 1},
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('propagates a supplied cancellation signal to transaction requests', async () => {
		const controller = new AbortController();
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify({transactions: []}), {
				status: 200,
				headers: {'content-type': 'application/json'},
			}),
		);

		await client.getAccountTransactions('account-id', {strategy: 'default'}, controller.signal);

		const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
		expect(requestInit.signal).toEqual(expect.any(AbortSignal));
		expect(requestInit.signal?.aborted).toBe(false);
		controller.abort();
		expect(requestInit.signal?.aborted).toBe(true);
	});

	it('ignores malformed optional transaction metadata while retaining the transaction', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					transactions: [
						{
							transaction_amount: {currency: 'EUR', amount: '4.00'},
							credit_debit_indicator: 'DBIT',
							transaction_date: 123,
							balance_after_transaction: {currency: 'EUR', amount: 'not-a-number'},
							exchange_rate: {
								unit_currency: 'US D',
								exchange_rate: 'invalid',
								instructed_amount: {currency: 'USDD', amount: '1.00'},
							},
							reference_number: 123,
						},
					],
				}),
				{status: 200, headers: {'content-type': 'application/json'}},
			),
		);

		await expect(client.getAccountTransactions('account-id', {strategy: 'default'})).resolves.toEqual({
			transactions: [
				expect.objectContaining({
					amount: '4.00',
					transactionDate: undefined,
					balanceAfterAmount: undefined,
					balanceAfterCurrency: undefined,
					instructedAmount: undefined,
					instructedCurrency: undefined,
					exchangeRate: undefined,
					exchangeRateUnitCurrency: undefined,
					referenceNumber: undefined,
				}),
			],
			unparseableCount: 0,
		});
	});

	it('classifies a response body that breaks off while it is read', async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(
				new ReadableStream({
					start(controller) {
						controller.error(new Error('body stream interrupted'));
					},
				}),
				{status: 503, headers: {'retry-after': '30'}},
			),
		);

		await expect(client.getAccountTransactions('account-id', {strategy: 'default'})).rejects.toMatchObject({
			name: 'EnableBankingClientError',
			code: 'provider_response_unreadable',
			providerStatus: 503,
			retryAfterSeconds: 30,
			retryAfterPresent: true,
		});
	});
});
