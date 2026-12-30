import {BANK_LIST} from '@wisp/contracts';

import {createBankTransaction} from '../../../../../test/fixtures/bank-transaction.fixture';
import {BankTransaction} from '../bank-transaction.entity';
import {
	createBankTransactionCategorizationInputHash,
	toBankTransactionCategorizationInput,
	toCategorizationSearch,
	toMerchantIdentificationName,
	toOwnerBank,
} from './bank-transaction-categorization-input';

function createTransaction(overrides: Partial<BankTransaction> = {}): BankTransaction {
	return createBankTransaction({
		currency: 'eur',
		creditDebitIndicator: 'DBIT',
		bankTransactionDescription: ' Card payment ',
		description: ' Coffee shop ',
		counterpartyName: ' Cafe ',
		merchantCategoryCode: '5814',
		remittanceInformation: ' Morning coffee ',
		balanceAfterAmount: '100.00',
		balanceAfterCurrency: 'EUR',
		instructedAmount: '12.50',
		instructedCurrency: 'USD',
		exchangeRate: '0.9',
		exchangeRateUnitCurrency: 'USD',
		exchangeRateType: 'SPOT',
		referenceNumber: 'reference',
		referenceNumberScheme: 'RF',
		...overrides,
	});
}

describe('bank transaction categorization input', () => {
	it('normalizes safe fields and derives direction without including identifiers', () => {
		const input = toBankTransactionCategorizationInput(createTransaction());

		expect(input).toEqual({
			correlationId: 'transaction-id',
			transactionDate: '2026-09-01',
			bookingDate: '2026-09-02',
			valueDate: '2026-09-03',
			amount: '-12.50',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			direction: 'EXPENSE',
			transactionType: 'CARD_PAYMENT',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			description: 'Coffee shop',
			counterpartyName: 'Cafe',
			bankTransactionDescription: 'Card payment',
			merchantCategoryCode: '5814',
			remittanceInformation: 'Morning coffee',
		});
		expect(JSON.stringify(input)).not.toContain('provider-id');
		expect(JSON.stringify(input)).not.toContain('account-id');
	});

	it('normalizes a numeric card code when the provider omits its subcode', () => {
		const input = toBankTransactionCategorizationInput({
			...createTransaction({
				transactionType: 'OTHER',
				bankTransactionCode: '426',
				bankTransactionSubCode: null,
			}),
			aspspName: 'ABN AMRO',
		});

		expect(input.transactionType).toBe('CARD_PAYMENT');
	});

	it('does not apply a provider-specific numeric code to another ASPSP', () => {
		const input = toBankTransactionCategorizationInput({
			...createTransaction({
				transactionType: 'OTHER',
				bankTransactionCode: '426',
				bankTransactionSubCode: null,
			}),
			aspspName: 'Synthetic Bank',
		});

		expect(input.transactionType).toBe('OTHER');
	});

	it('re-derives the transaction type when the stored value is stale', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				transactionType: 'TRANSFER',
				bankTransactionCode: '944',
				bankTransactionSubCode: null,
				bankTransactionDescription: null,
			}),
		);

		expect(input.transactionType).toBe('OTHER');
	});

	it('keeps the hash stable across insignificant text and case changes', () => {
		const first = createTransaction();
		const second = createTransaction({
			currency: ' EUR ',
			description: '  Coffee shop  ',
			counterpartyName: ' Cafe ',
			bankTransactionDescription: 'Card payment ',
			remittanceInformation: 'Morning coffee',
		});

		expect(createBankTransactionCategorizationInputHash(first)).toBe(
			createBankTransactionCategorizationInputHash(second),
		);
	});

	it('hashes the classified fields of fixed rows to pinned values', () => {
		expect(createBankTransactionCategorizationInputHash(createTransaction({amount: '-12.50000000'}))).toBe(
			'c953635763b1e845ca217309f31eb5867c3d0897ed821d66af870b8477b750f1',
		);
		const located = toBankTransactionCategorizationInput(
			Object.assign(
				createBankTransaction({
					description: 'Example Bakery',
					counterpartyName: null,
					merchantCategoryCode: ' 5462 ',
					amount: '-3.10',
				}),
				{merchantLocation: {city: ' Exampletown ', region: null, country: 'nl', streetName: 'Private Street'}},
			),
		);
		const previousManualCategories = [{category: 'SHOPPING' as const, count: 1, recentExamples: []}];
		expect(createBankTransactionCategorizationInputHash({...located, previousManualCategories})).toBe(
			'c5b38589e5db66cb108bb6f968f955ba0c566f9ed45683583860a3154baeb387',
		);
	});

	it('keeps the hash stable across database numeric scale normalization', () => {
		expect(createBankTransactionCategorizationInputHash(createTransaction({amount: '2.50'}))).toBe(
			createBankTransactionCategorizationInputHash(createTransaction({amount: '2.50000000'})),
		);
	});

	it.each([
		['transaction date', {transactionDate: '2026-09-04'}],
		['booking date', {bookingDate: '2026-09-04'}],
		['value date', {valueDate: '2026-09-04'}],
		['amount, keeping its sign', {amount: '-14.75'}],
	])('keeps the hash when only the %s changes', (_field, override) => {
		expect(createBankTransactionCategorizationInputHash(createTransaction())).toBe(
			createBankTransactionCategorizationInputHash(createTransaction(override as Partial<BankTransaction>)),
		);
	});

	it('does not change the hash when only the stored type is stale', () => {
		expect(createBankTransactionCategorizationInputHash(createTransaction())).toBe(
			createBankTransactionCategorizationInputHash(createTransaction({transactionType: 'TRANSFER'})),
		);
	});

	it.each([
		['amount sign', {amount: '12.50'}],
		['direction indicator', {creditDebitIndicator: 'CRDT'}],
		['bank transaction code', {bankTransactionCode: 'PMNT2'}],
		['bank transaction sub-code', {bankTransactionSubCode: 'CARD2'}],
		['description', {description: 'Different description'}],
		['counterparty', {counterpartyName: 'Different counterparty'}],
		['bank transaction description', {bankTransactionDescription: 'Different bank description'}],
		['merchant category code', {merchantCategoryCode: '5999'}],
		['remittance information', {remittanceInformation: 'Different remittance'}],
		['merchant location', {merchantLocation: {city: 'Differenttown', region: 'Different Region', country: 'BE'}}],
	])('changes the hash when %s changes', (_field, override) => {
		expect(createBankTransactionCategorizationInputHash(createTransaction())).not.toBe(
			createBankTransactionCategorizationInputHash(createTransaction(override as Partial<BankTransaction>)),
		);
	});

	it('does not hash excluded financial and provider identity fields', () => {
		const first = createTransaction();
		const second = createTransaction({
			balanceAfterAmount: '999.00',
			instructedAmount: '99.00',
			exchangeRate: '1.2',
			referenceNumber: 'different-reference',
			bankAccountId: 'different-account',
			providerTransactionId: 'different-provider-id',
			entryReference: 'different-entry',
		});

		expect(createBankTransactionCategorizationInputHash(first)).toBe(
			createBankTransactionCategorizationInputHash(second),
		);
	});

	it('caps remittance information at 2,000 characters', () => {
		const remittanceInformation = 'x'.repeat(2_500);
		const input = toBankTransactionCategorizationInput(createTransaction({remittanceInformation}));

		expect(input.remittanceInformation).toHaveLength(2_000);
		expect(input.remittanceInformation).toBe(remittanceInformation.slice(0, 2_000));
	});

	it('redacts high-risk remittance identifiers before provider use', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				remittanceInformation: 'IBAN NL00 TEST 0000 0000 00 contact test@example.com NR:ABC123456 1234567',
			}),
		);

		expect(input.remittanceInformation).toBe('IBAN [REDACTED] contact [REDACTED] NR:[REDACTED]');
	});

	it('redacts identifiers from all provider-bound text while preserving useful category context', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				description:
					'SEPA card purchase at Example Corner Shop in 2024. 020 000 0000. IBAN: NL00 TEST 0000 0000 00 BIC: TESTXX00 Ref: TXN-20260918-ABCD abc0123456789def01 0f1e2d3c4b5a69 9876543210987654 Order Jouw bestelling 424242 https://shop.example/orders/123456?token=sample-token sales@example.test',
				counterpartyName:
					'Example Hardware Store Card: 9999 999999 99999 Account no: 1234/5678/90 Reference number: QZXB 2345.6789.77 Ref: ABCD 1234 Reference: AB12 3456 Reference number: 1234 AB12 Reference: 1234/ABCD.Reference number: 5678 Reference: 9876/ABCD-XYZ',
				bankTransactionDescription: 'Retail purchase account NL00 TEST 0000 0000 00',
				remittanceInformation: 'Invoice 1234567 phone +1 202-555-0100 Mandate: MND123',
			}),
		);
		const serializedText = JSON.stringify({
			description: input.description,
			counterpartyName: input.counterpartyName,
			bankTransactionDescription: input.bankTransactionDescription,
			remittanceInformation: input.remittanceInformation,
		});

		expect(input.description).toContain('SEPA card purchase at Example Corner Shop in 2024');
		expect(input.description).toContain('Order Jouw bestelling');
		expect(input.description).toContain('shop.example');
		expect(input.counterpartyName).toContain('Example Hardware Store');
		expect(input.counterpartyName).toContain('Card: [REDACTED]');
		expect(input.counterpartyName).toContain('Account no: [REDACTED]');
		expect(input.counterpartyName).toContain('Reference number: [REDACTED]');
		expect(input.counterpartyName).toContain('Ref: [REDACTED]');
		expect(input.counterpartyName).toContain('Reference: [REDACTED]');
		expect(input.counterpartyName).toContain('Reference: [REDACTED].Reference number: [REDACTED]');
		expect(input.bankTransactionDescription).toContain('Retail purchase');
		expect(input.remittanceInformation).toContain('Invoice');
		expect(serializedText).not.toMatch(
			/NL00|TESTXX00|TXN-20260918-ABCD|abc0123456789def01|0f1e2d3c4b5a69|9876543210987654|424242|1234567|123456|sample-token|sales@example\.test|\+1 202-555-0100|MND123|020 000 0000|0000|000000|9999|999999|1234|5678|90|2345|6789|77|QZXB|ABCD|AB12|3456|9876|XYZ/,
		);
		expect(input.amount).toBe('-12.50');
		expect(input.transactionDate).toBe('2026-09-01');
		expect(input.bankTransactionCode).toBe('PMNT');
		expect(input.merchantCategoryCode).toBe('5814');
	});

	it('keeps a merchant word glued to a reference and redacts the reference', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				description: 'Omschrijving: ExampleRFID000111222 XYZ Kenmerk: RFID000111222XYZ',
				remittanceInformation: 'ExampleREF-0012-3456 refund',
			}),
		);

		expect(input.description).toBe('Omschrijving: Example [REDACTED] XYZ Kenmerk: [REDACTED]');
		expect(input.remittanceInformation).toBe('Example [REDACTED] refund');
	});

	it.each(['abc5123456789def01', 'Ab5123456789CDEF', 'TXN-20260918-ABCD', 'Example5511223344aa', 'Abc123DEF456'])(
		'redacts the whole opaque identifier %s when no merchant word leads it',
		(identifier) => {
			const input = toBankTransactionCategorizationInput(
				createTransaction({description: `Payment ${identifier}`}),
			);

			expect(input.description).toBe('Payment [REDACTED]');
		},
	);

	it('does not hash changes to redacted transaction references', () => {
		expect(
			createBankTransactionCategorizationInputHash(createTransaction({description: 'Coffee order 1234567'})),
		).toBe(createBankTransactionCategorizationInputHash(createTransaction({description: 'Coffee order 7654321'})));
	});

	it('treats malformed merchant category codes as absent evidence', () => {
		const input = toBankTransactionCategorizationInput(createTransaction({merchantCategoryCode: 'not-an-mcc'}));

		expect(input.merchantCategoryCode).toBeNull();
	});

	it('searches only the selected merchant name', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				amount: '-39.99',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				counterpartyName: 'Example Merchant via Payment Service',
				merchantCategoryCode: null,
				description: 'SEPA iDEAL IBAN: NL00TEST0123456789 Order 123456789',
				remittanceInformation: 'Order 123456789',
			}),
		);

		const result = toCategorizationSearch(input);

		expect(result).toEqual({
			merchantName: 'Example Merchant via Payment Service',
			merchantLocation: null,
			searchQuery: 'Example Merchant via Payment Service',
		});

		const serialized = JSON.stringify(result);
		expect(serialized).not.toContain('NL00TEST0123456789');
		expect(serialized).not.toContain('123456789');
		expect(serialized).not.toContain('provider-id');
		expect(serialized).not.toContain('account-id');
		expect(serialized).not.toContain('Order 123456789');
	});

	it('preserves only a safe upstream merchant location for web search', () => {
		const input = toBankTransactionCategorizationInput(
			Object.assign(createTransaction({counterpartyName: 'Example Merchant', description: null}), {
				merchantLocation: {
					city: ' Exampletown ',
					region: ' Example Region ',
					country: 'nl',
					streetName: 'Private Street',
					postCode: '9999 ZZ',
				},
			}),
		);

		expect(input.merchantLocation).toEqual({city: 'Exampletown', region: 'Example Region', country: 'NL'});

		expect(toCategorizationSearch(input)).toEqual({
			merchantName: 'Example Merchant',
			merchantLocation: 'Exampletown Example Region NL',
			searchQuery: 'Example Merchant Exampletown Example Region NL',
		});
	});

	it('canonicalizes Google Pay card descriptions before web search', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				description: 'BEA, Google Pay Example Coffee Shop C21,PAS999 NR:TEST12345, 12.03.26/20:53 Sampletown',
			}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'Example Coffee Shop',
			merchantLocation: 'Sampletown',
			searchQuery: 'Example Coffee Shop Sampletown',
		});
	});

	it('separates the merchant and location from a noisy Example Vending Cafe card description', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: 'BEA, Google Pay Example Vending Cafe,PAS999 NR:TEST12345, 04.09.26/19:00 TESTVILLE',
			}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'Example Vending Cafe',
			merchantLocation: 'TESTVILLE',
			searchQuery: 'Example Vending Cafe TESTVILLE',
		});
	});

	it.each([
		{
			name: 'the place and the country',
			tail: 'Sampletown, Land: FRA',
			merchantLocation: 'Sampletown France',
			searchQuery: 'Example Shop Sampletown France',
		},
		{
			name: 'neither the amount nor the exchange rate and fee of a foreign currency payment',
			tail: 'SAMPLETOWN, Land: ROU RON 114,99 1EUR=5,1426 RON ECB Koers=5,2343004 OPSLAG=1,78% KOSTEN 0,15EUR ACHTERAF BEREKEND',
			merchantLocation: 'SAMPLETOWN Romania',
			searchQuery: 'Example Shop SAMPLETOWN Romania',
		},
		{
			name: 'only the country when the place is a web address',
			tail: 'example.com/CP, Land: GBR GBP 20,00 1EUR=0,8450 GBP KOSTEN EUR0,15 ACHTERAF BEREKEND',
			merchantLocation: 'United Kingdom',
			searchQuery: 'Example Shop United Kingdom',
		},
		{
			name: "Romania for the bank's older code",
			tail: 'Sampletown, Land: ROM RON 11,00 1EUR=4,8672 RON',
			merchantLocation: 'Sampletown Romania',
			searchQuery: 'Example Shop Sampletown Romania',
		},
		{
			name: 'only the place when the country code is unknown',
			tail: 'Sampletown, Land: QQQ USD 12,00 1EUR=1,1000 USD',
			merchantLocation: 'Sampletown',
			searchQuery: 'Example Shop Sampletown',
		},
		{
			name: 'only the country when the bank prints no place',
			tail: 'Land: GBR GBP 20,00 1EUR=0,8450 GBP KOSTEN EUR0,15',
			merchantLocation: 'United Kingdom',
			searchQuery: 'Example Shop United Kingdom',
		},
		{
			name: 'the place and country when the line breaks after the country',
			tail: 'Sampletown, Land: GBR GBP 20,00 1EUR=0,8450 GBP\nECB Koers=5,23 OPSLAG=1,78%',
			merchantLocation: 'Sampletown United Kingdom',
			searchQuery: 'Example Shop Sampletown United Kingdom',
		},
		{
			name: 'the place and country when the amount is negative',
			tail: 'Sampletown, Land: GBR GBP -20,50 1EUR=0,8450 GBP',
			merchantLocation: 'Sampletown United Kingdom',
			searchQuery: 'Example Shop Sampletown United Kingdom',
		},
		{
			name: 'the place and country when the amount comes before its currency',
			tail: 'Sampletown, Land: GBR 20,50 GBP 1EUR=0,8450 GBP',
			merchantLocation: 'Sampletown United Kingdom',
			searchQuery: 'Example Shop Sampletown United Kingdom',
		},
		{
			name: 'no amount when the country label is spaced',
			tail: 'Sampletown, Land : GBR GBP 20,00',
			merchantLocation: 'Sampletown United Kingdom',
			searchQuery: 'Example Shop Sampletown United Kingdom',
		},
	])('searches a card payment abroad with $name', ({tail, merchantLocation, searchQuery}) => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: `BEA, Google Pay Example Shop,PAS999 NR:TEST12345, 04.09.26/19:00 ${tail}`,
			}),
		);

		expect(toCategorizationSearch(input)).toEqual({merchantName: 'Example Shop', merchantLocation, searchQuery});
	});

	it.each([
		[
			'BEA, SQ*,PAS999 NR:TEST12345, 04.09.26/19:00 Sampletown, Land: GBR GBP 20,00 1EUR=0,8450 GBP',
			'BEA SQ* 00 Sampletown United Kingdom',
		],
		['EXAMPLE SHOP >SAMPLETOWN 06.10.2026 14U32 USD 50.00 1 EUR=1.234 USD', 'EXAMPLE SHOP >SAMPLETOWN'],
		['EXAMPLE SHOP >SAMPLETOWN 06.10.2026 14U32 JPY 750 1 EUR=160.25 JPY', 'EXAMPLE SHOP >SAMPLETOWN'],
		['Example Shop 1.234,56 USD Sampletown', 'Example Shop Sampletown'],
		['Example Shop €12.50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop EUR12,50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop KWD 12.345 Sampletown', 'Example Shop Sampletown'],
		['Example Shop USD 1 250.50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop 750 JPY Sampletown', 'Example Shop Sampletown'],
		['Example Shop 75 USD 2.50 EUR Sampletown', 'Example Shop Sampletown'],
		['Example Shop GBP -250 Sampletown', 'Example Shop Sampletown'],
		['Example Shop ₹78.50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop ₹780 Sampletown', 'Example Shop Sampletown'],
		['Example Shop usd 75 Sampletown', 'Example Shop Sampletown'],
		['Example Shop USD.50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop USD −750 Sampletown', 'Example Shop Sampletown'],
		['Example Shop Sampletown, Land: gbr GBP 20,00', 'Example Shop Sampletown'],
		['Example Shop USD .50 Sampletown', 'Example Shop Sampletown'],
		['Example Shop JPY: 750 Sampletown', 'Example Shop Sampletown'],
		['Example Shop 555.010-123 Sampletown', 'Example Shop Sampletown'],
		[
			'Example Shop Sampletown, Land: GBR GBP 20,00 1EUR=0,8450 GBP\nECB Koers=5,23 OPSLAG=1,78% KOSTEN EUR0,15',
			'Example Shop Sampletown',
		],
		['Example Shop Sampletown, Land: QQQ USD 12,00 1EUR=1,1000 USD', 'Example Shop Sampletown'],
		['Example Shop 12,50 EUR 3 Sampletown', 'Example Shop Sampletown'],
		['Example Shop Sampletown USD 50,00 Koers 1,234', 'Example Shop Sampletown Koers'],
		['Example Shop Sampletown Koers 160,234567', 'Example Shop Sampletown Koers'],
	])('searches %j as %j, without its amounts, rates and references', (description, searchQuery) => {
		const input = toBankTransactionCategorizationInput(createTransaction({counterpartyName: null, description}));

		expect(toCategorizationSearch(input)?.searchQuery).toBe(searchQuery);
	});

	it('names the place once when the merchant name already holds it', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description:
					'BEA, Google Pay Example Shop Sampletown,PAS999 NR:TEST12345, 04.09.26/19:00 Sampletown, Land: FRA',
			}),
		);

		expect(toCategorizationSearch(input)?.searchQuery).toBe('Example Shop Sampletown France');
	});

	it('keeps the location when a counterparty name is present', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: 'Example Vending Cafe',
				description: 'BEA, Google Pay Example Vending Cafe,PAS999 NR:TEST12345, 04.09.26/19:00 TESTVILLE',
			}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'Example Vending Cafe',
			merchantLocation: 'TESTVILLE',
			searchQuery: 'Example Vending Cafe TESTVILLE',
		});
	});

	it('separates the location from the Example Vending Cafe - Lobby card merchant', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description:
					'BEA, Google Pay Example Vending Cafe - Lobby,PAS999 NR:TEST12345, 04.09.26/19:00 TESTVILLE',
			}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'Example Vending Cafe - Lobby',
			merchantLocation: 'TESTVILLE',
			searchQuery: 'Example Vending Cafe - Lobby TESTVILLE',
		});
	});

	it('uses a bare merchant as the query when no location is available', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({counterpartyName: 'Example Merchant', description: null}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'Example Merchant',
			merchantLocation: null,
			searchQuery: 'Example Merchant',
		});
	});

	it('preserves a payment-domain merchant identity for web search', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: 'Www.payment.examplefitness',
				bankTransactionDescription: null,
			}),
		);

		expect(toCategorizationSearch(input)).toMatchObject({
			merchantName: 'examplefitness',
			merchantLocation: null,
			searchQuery: 'examplefitness',
		});
	});

	it('does not preserve numeric payment-domain identifiers for web search', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: 'Www.payment.123456789',
				bankTransactionDescription: null,
			}),
		);

		const result = toCategorizationSearch(input);

		expect(result).toBeNull();
	});

	it('prefers a nonblank counterparty over a noisy card description', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: 'Known Merchant',
				description: 'BEA, Google Pay Example Coffee Shop,PAS999 NR:TEST12345, 12.03.26/20:53 Sampletown',
			}),
		);

		expect(toCategorizationSearch(input)?.merchantName).toBe('Known Merchant');
	});

	it('does not search the web for a card line whose merchant is only a card tap identifier', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: 'BEA, Google Pay NLOVABCDEFGHIJKL12,PAS999 NR:TEST12345, 12.03.26/20:53 transit.example',
			}),
		);

		expect(toCategorizationSearch(input)).toBeNull();
	});

	it.each(['PLAYSTATION5', 'MEDIAMARKT12'])(
		'searches a one-word merchant name with a store number (%s)',
		(counterpartyName) => {
			const input = toBankTransactionCategorizationInput(
				createTransaction({counterpartyName, description: null}),
			);

			expect(toCategorizationSearch(input)?.merchantName).toBe(counterpartyName);
		},
	);

	it('falls back to the bank transaction description when the description is missing', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: null,
				description: null,
				bankTransactionDescription: 'Fallback Merchant',
			}),
		);

		expect(toCategorizationSearch(input)?.merchantName).toBe('Fallback Merchant');
	});

	it.each(['Google Pay', 'Apple Pay', 'Bancontact', 'ACH', 'SEPA Wero'])(
		'does not depend on a locale-specific payment-prefix list for %s',
		(paymentPrefix) => {
			const result = toCategorizationSearch(
				toBankTransactionCategorizationInput(
					createTransaction({
						counterpartyName: `${paymentPrefix} ACME email@example.com IBAN NL00TEST0123456789 Order 123456789 Transitville 1234`,
					}),
				),
			);

			expect(result?.merchantName).toBe(`${paymentPrefix} ACME Transitville`);
			expect(JSON.stringify(result)).not.toMatch(/email@example\.com|NL00TEST0123456789|123456789|1234/);
		},
	);

	it.each([
		['unlabelled alphanumeric references', 'ACME invoice ABC123456', 'ACME'],
		['short unlabelled mixed identifiers', 'ACME C12345', 'ACME'],
		['URLs', 'ACME https://example.com/invoices/ABC123456', 'ACME'],
		['web addresses with an @ in the path', 'ACME example.com/@example.shop/receipt?token=sampleSecret', 'ACME'],
		['domains', 'ACME merchant.example.com', 'ACME'],
		['formatted phone identifiers', 'ACME +31 (0)6 1234 5678', 'ACME'],
		['formatted account identifiers', 'ACME 1234-5678-9012', 'ACME'],
		['underscore-delimited identifiers', 'ACME_123456', undefined],
		['underscore-delimited IBAN', 'ACME NL00_TEST_0000_0000_00', 'ACME'],
		['short labeled numeric identifiers', 'ACME Order 123', 'ACME'],
		['short labeled ID references', 'ACME ID ABC12', 'ACME'],
		['short labeled invoice references', 'ACME invoice AB12', 'ACME'],
		['underscore-separated identifiers', 'ACME order_ABC123', 'ACME'],
		['short labeled mixed identifiers', 'ACME ref: ABC12', 'ACME'],
		['ordinary numeric brand tokens', '4Q Store', '4Q Store'],
		['ordinary hyphenated brand tokens', '7-Example', '7-Example'],
	] as const)('removes %s from web-search merchant names', (_case, counterpartyName, expected) => {
		const result = toCategorizationSearch(
			toBankTransactionCategorizationInput(createTransaction({counterpartyName})),
		);

		expect(result?.merchantName).toBe(expected);
	});

	it.each([
		['a card payment', 'CARD', 'Example Market 0018 C21', 'Example Market'],
		['a card payment naming only a till code', 'CARD', 'C21', 'C21'],
		['a transfer', 'ICDT', 'Example Market 0018 C21', 'Example Market C21'],
	])('searches and identifies %s (%s) to %s as %s', (_case, bankTransactionSubCode, text, expected) => {
		for (const counterpartyName of [text, null]) {
			const input = toBankTransactionCategorizationInput(
				createTransaction({bankTransactionSubCode, counterpartyName, description: text}),
			);
			expect(toCategorizationSearch(input)).toEqual({
				merchantName: expected,
				merchantLocation: null,
				searchQuery: expected,
			});
			expect(toMerchantIdentificationName(input)).toBe(expected);
		}
	});

	it('returns null when all merchant text is empty or redacted', () => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({
				counterpartyName: '',
				description: 'IBAN NL00TEST0123456789 Order 123456789',
				bankTransactionDescription: 'Card payment',
			}),
		);

		expect(toCategorizationSearch(input)).toBeNull();
	});

	it.each([
		['Example-shop.com', null, 'Example-shop.com'],
		['www.example-shop.com/orders/ABC123456 via Example Pay', null, 'example-shop.com via Example Pay'],
		['www.example-shop.com/@example.shop/receipt?token=sampleSecret', null, 'example-shop.com'],
		['example-shop.com/@example.shop/receipt?token=sampleSecret', null, 'example-shop.com'],
		['EXAMPLE LAND: THE INDOOR PARK', null, 'EXAMPLE LAND THE INDOOR PARK'],
		['EXAMPLE LAND: THE 2ND FLOOR', null, 'EXAMPLE LAND THE 2ND FLOOR'],
		['EXAMPLE LAND: CAN DO IT', null, 'EXAMPLE LAND CAN DO IT'],
		['Example Land: Can You Escape 2', null, 'Example Land Can You Escape 2'],
		['SEK Travel Sampletown', null, 'SEK Travel Sampletown'],
		['BOB 24 Example Shop', null, 'BOB 24 Example Shop'],
		['Card payment', 'Example Shop Land: GBR GBP 20,00 1EUR=0,8450 GBP\nKoers=5,23 OPSLAG=1,78%', 'Example Shop'],
		['04.09.26 KFC Sampletown', null, 'KFC Sampletown'],
		['Example 24/7 ALL ACCESS FITNESS', null, 'Example 24/7 ALL ACCESS FITNESS'],
		['TOP 40 Example Shop', null, 'TOP 40 Example Shop'],
		['CAESAR 5 Sampletown', null, 'CAESAR 5 Sampletown'],
		['pay.example-gym.test via Example Pay', null, 'pay.example-gym.test via Example Pay'],
		['Example Shop, mail info@example-shop.test ref 12345678', null, 'Example Shop mail'],
		[
			'SEPA Incasso algemeen doorlopend Incassant: NL00ZZZ000000000000 Naam: Buckaroo Stichting Derdengelden Machtiging: example-ref Omschrijving: Example Fitness B.V. Example City: 2026-12345',
			'Buckaroo Stichting Derde',
			'Example Fitness B.V.',
		],
	])('names a merchant %j (counterparty %j) for identification as %j', (description, counterpartyName, name) => {
		const input = toBankTransactionCategorizationInput(
			createTransaction({counterpartyName, description, bankTransactionDescription: null}),
		);
		expect(toMerchantIdentificationName(input)).toBe(name);
	});

	it.each([
		...BANK_LIST.map(({name}) => [name, name]),
		['Example Bank NL91ABNA0417164300', 'Example Bank [REDACTED]'],
		['Example Bank user@example.com', 'Example Bank [REDACTED]'],
		['www.example.com/@example.shop/receipt?token=sampleSecret', 'example.com'],
		['example.com/@example.shop/receipt?token=sampleSecret', 'example.com'],
	])("sends an imported account's bank name %j as %j", (bankName, sent) => {
		expect(
			toOwnerBank({
				bankName,
				providerAccountId: 'file:001234:EUR',
				currency: 'EUR',
				iban: null,
				bankIdentity: null,
				bankConnection: {provider: 'file', aspspName: 'Imported files', aspspCountry: 'ZZ'},
			}),
		).toEqual({name: sent});
	});
});
