import type {BankTransactionCategory} from '@wisp/contracts';

import type {MerchantKind} from '../categorization/bank-transaction-categorization.types';
import {getBankTransactionMerchantKey} from '../categorization/bank-transaction-merchant-key';
import {type RecurringEvidence, inferRecurringIdentities} from './recurring-payee-identity';
import {detectRecurringSeries} from './recurring-series-detection';

let nextId = 0;

function row(overrides: Partial<RecurringEvidence> = {}): RecurringEvidence {
	const base = {
		id: `row-${++nextId}`,
		bankAccountId: 'account-1',
		date: '2026-01-05',
		currency: 'EUR',
		amountCents: 2400n,
		baseAmountCents: 2400n,
		counterpartyName: 'Example Service' as string | null,
		description: null as string | null,
		transactionType: 'OTHER' as string | null,
		category: 'SERVICES' as BankTransactionCategory | null,
		...overrides,
	};
	const indicator = overrides.merchantKey?.startsWith('INCOME:') ? 'CRDT' : 'DBIT';
	return {
		...base,
		merchantKey:
			overrides.merchantKey ?? getBankTransactionMerchantKey({...base, creditDebitIndicator: indicator})!,
		name: base.counterpartyName ?? base.description ?? 'Transaction',
	};
}

function sepaDebit(name: string, overrides: Partial<RecurringEvidence> = {}): RecurringEvidence {
	return row({
		counterpartyName: name,
		description: `SEPA Incasso Incassant: EXAMPLECREDITOR Naam: ${name} Machtiging: EXAMPLEMANDATE IBAN: NL91ABNA0417164300 Omschrijving: Example billing`,
		...overrides,
	});
}

function personNaming(name: string): RecurringEvidence {
	return sepaDebit(name, {bankAccountId: 'account-2', counterpartyName: 'Alex Example', merchantKind: 'PERSON'});
}

function card(merchant: string): RecurringEvidence {
	return row({
		counterpartyName: 'Example Acquirer',
		description: `BEA, ${merchant},PAS123 NR:123`,
		transactionType: 'CARD_PAYMENT',
	});
}

function identity(rows: RecurringEvidence[]): (string | undefined)[] {
	return inferRecurringIdentities(rows).map(({recurringPayeeKey}) => recurringPayeeKey);
}

describe('inferRecurringIdentities', () => {
	it('carries available recipient identifiers separately from payee identity', () => {
		const source = {
			...row({counterpartyName: 'Alex Example', category: 'HOUSING_AND_UTILITIES'}),
			counterpartyIban: 'nl91 abna 0417 1643 00',
		};
		const structured = sepaDebit('Alex Example', {category: 'HOUSING_AND_UTILITIES'});
		const conflicting = {...structured, counterpartyIban: 'DE89370400440532013000'};
		expect(inferRecurringIdentities([source, structured, conflicting])).toEqual([
			expect.objectContaining({recipientIbans: ['NL91ABNA0417164300']}),
			expect.objectContaining({recipientIbans: ['NL91ABNA0417164300']}),
			expect.objectContaining({recipientIbans: ['DE89370400440532013000', 'NL91ABNA0417164300']}),
		]);
	});

	it('carries the original person-transfer evidence on a full-name key', () => {
		const source = row({
			counterpartyName: null,
			description: 'Transfer to ALEX-SAM EXAMPLE',
			transactionType: 'TRANSFER',
			category: 'HOUSING_AND_UTILITIES',
		});
		const counterpartyOnly = row({counterpartyName: 'Alex-Sam Exämple', category: 'HOUSING_AND_UTILITIES'});
		expect(inferRecurringIdentities([source, counterpartyOnly])).toEqual([
			expect.objectContaining({merchantKey: 'EXPENSE:alex-sam example', personTransfer: true}),
			expect.objectContaining({merchantKey: 'EXPENSE:alex-sam example', personTransfer: true}),
		]);
	});
	it.each([
		['a person', 'PERSON', []],
		['a business', 'BUSINESS', [{cadence: 'YEARLY', amountKind: 'FIXED'}]],
	] as const)(
		'gives two equal yearly payments to a payee that merchant identification named %s the series %j',
		(_case, merchantKind, expected) => {
			const rows = ['2025-03-10', '2026-03-12'].map((date) =>
				row({
					date,
					amountCents: 12000n,
					baseAmountCents: 12000n,
					counterpartyName: 'Alex Example',
					category: 'LOANS_AND_DEBT',
					merchantKind,
				}),
			);
			expect(detectRecurringSeries(inferRecurringIdentities(rows), '2026-10-17')).toEqual(
				expected.map((series) => expect.objectContaining(series)),
			);
		},
	);
	it.each<[string, MerchantKind | null, () => RecurringEvidence[]]>([
		['names the business', 'BUSINESS', () => [personNaming('Example Finance')]],
		[
			'names an unidentified payee that names the business',
			'BUSINESS',
			() => [
				sepaDebit('Example Broker', {
					bankAccountId: 'account-2',
					counterpartyName: 'Alex Example',
					merchantKind: 'PERSON',
				}),
				sepaDebit('Example Finance', {bankAccountId: 'account-2', counterpartyName: 'Example Broker'}),
			],
		],
		['names an unclear payee', 'UNCLEAR', () => [personNaming('Example Finance')]],
		['names a payee not identified yet', null, () => [personNaming('Example Finance')]],
	])('keeps a yearly series when a payment to a person %s', (_case, kind, others) => {
		const business = ['2025-03-10', '2026-03-12'].map((date) =>
			row({
				date,
				amountCents: 12000n,
				baseAmountCents: 12000n,
				counterpartyName: 'Example Finance',
				category: 'LOANS_AND_DEBT',
				merchantKind: kind,
			}),
		);
		const linked = others().map((other) => ({
			...other,
			date: '2026-06-01',
			amountCents: 4500n,
			baseAmountCents: 4500n,
			category: 'LOANS_AND_DEBT' as const,
		}));
		expect(detectRecurringSeries(inferRecurringIdentities([...business, ...linked]), '2026-10-17')).toEqual([
			expect.objectContaining({cadence: 'YEARLY', transactionIds: business.map(({id}) => id)}),
		]);
	});
	it('keeps one monthly series to a person paid by transfer text and by payee name once identification names the person', () => {
		const loan = {amountCents: 12000n, baseAmountCents: 12000n, category: 'LOANS_AND_DEBT'} as const;
		const rows = [
			row({
				...loan,
				date: '2026-01-10',
				counterpartyName: null,
				description: 'Transfer to Alex Example,',
				transactionType: 'TRANSFER',
			}),
			row({
				...loan,
				date: '2026-02-10',
				counterpartyName: null,
				description: 'Transfer to Alex Example,',
				transactionType: 'TRANSFER',
			}),
			row({...loan, date: '2026-03-10', counterpartyName: 'Alex Example', merchantKind: 'PERSON'}),
		];
		expect(detectRecurringSeries(inferRecurringIdentities(rows), '2026-03-20')).toEqual([
			expect.objectContaining({cadence: 'MONTHLY', transactionIds: rows.map(({id}) => id)}),
		]);
	});
	it('keeps a business yearly series split over two names a payment to a person also names, in any row order', () => {
		const yearly = {amountCents: 12000n, baseAmountCents: 12000n, category: 'LOANS_AND_DEBT'} as const;
		const finance = row({
			...yearly,
			date: '2025-03-10',
			counterpartyName: 'Example Finance',
			merchantKind: 'BUSINESS',
		});
		const broker = sepaDebit('Example Finance', {
			...yearly,
			date: '2026-03-12',
			counterpartyName: 'Example Broker',
		});
		const person = sepaDebit('Example Broker', {
			...yearly,
			date: '2026-06-01',
			amountCents: 4500n,
			baseAmountCents: 4500n,
			bankAccountId: 'account-2',
			counterpartyName: 'Alex Example',
			merchantKind: 'PERSON',
		});
		for (const rows of [
			[finance, broker, person],
			[person, broker, finance],
		])
			expect(detectRecurringSeries(inferRecurringIdentities(rows), '2026-10-17')).toEqual([
				expect.objectContaining({cadence: 'YEARLY', transactionIds: [finance.id, broker.id]}),
			]);
	});

	it.each<[string, Partial<RecurringEvidence>, boolean]>([
		['a single-word transfer payee', {counterpartyName: null, description: 'Transfer to Example'}, true],
		[
			'a transfer description beside the counterparty name the key comes from',
			{counterpartyName: 'Example Energy B.V.', description: 'Transfer to Example Energy BV'},
			false,
		],
	])('marks a person transfer only when the key comes from the transfer text: %s', (_case, overrides, expected) => {
		const [result] = inferRecurringIdentities([row({transactionType: 'TRANSFER', category: null, ...overrides})]);
		expect(result.personTransfer ?? false).toBe(expected);
	});
	it.each<[string, () => RecurringEvidence[], boolean]>([
		[
			'a transfer description and the later counterparty name',
			() => [
				row({
					counterpartyName: null,
					description: 'To Exámple School',
					transactionType: 'TRANSFER',
					category: 'EDUCATION',
				}),
				row({counterpartyName: 'EXAMPLE SCHOOL', category: 'EDUCATION'}),
			],
			false,
		],
		[
			'a person-transfer description and the structured SEPA name of another row',
			() => [
				row({
					counterpartyName: null,
					description: 'Transfer to Alex Example',
					transactionType: 'TRANSFER',
					category: 'LOANS_AND_DEBT',
				}),
				row({
					counterpartyName: 'Example Payee',
					description: 'SEPA Overboeking Naam: Alex Example IBAN: NL91ABNA0417164300',
					category: 'LOANS_AND_DEBT',
				}),
			],
			true,
		],
		[
			'a counterparty and the structured SEPA name of another row',
			() => [
				row({
					counterpartyName: 'Example Former Entity',
					description: 'SEPA Overboeking Naam: Example Current Entity IBAN: NL91ABNA0417164300',
				}),
				row({counterpartyName: 'Example Current Entity'}),
			],
			false,
		],
		[
			'structured company names written with different spacing',
			() => [sepaDebit('Example Music AB'), sepaDebit('EXAMPLEMUSICAB')],
			false,
		],
		[
			'structured company names on transfers without a mandate',
			() =>
				['Example Society AB', 'EXAMPLESOCIETYAB'].map((name) =>
					row({
						counterpartyName: name,
						description: `SEPA Overboeking Naam: ${name} IBAN: NL91ABNA0417164300`,
						transactionType: 'TRANSFER',
					}),
				),
			false,
		],
	])('links one payee across %s, a person on every row or on none', (_label, rows, person) => {
		const [first, second] = inferRecurringIdentities(rows());
		expect(first.recurringPayeeKey).toMatch(/^EXPENSE:automatic-recurring:[0-9a-f]{64}$/);
		expect(second.recurringPayeeKey).toBe(first.recurringPayeeKey);
		expect([first.personTransfer ?? false, second.personTransfer ?? false]).toEqual([person, person]);
	});

	it.each<[string, () => RecurringEvidence[]]>([
		['a shared creditor, mandate and IBAN', () => [sepaDebit('Example Cinema'), sepaDebit('Example Pharmacy')]],
		[
			'a company-name prefix',
			() => [row({counterpartyName: 'Example Fit'}), row({counterpartyName: 'Example Fitness'})],
		],
		[
			'a location-looking suffix',
			() => [row({counterpartyName: 'Example Gym'}), row({counterpartyName: 'Example Gym Exampletown'})],
		],
		['one card acquirer for two printed merchants', () => [card('Example Books'), card('Example Shoes')]],
		[
			'card text beginning with "To"',
			() => [
				row({
					counterpartyName: null,
					description: 'BEA, To Example Shop,PAS123 NR:123',
					transactionType: 'CARD_PAYMENT',
				}),
				row({counterpartyName: 'Example Shop'}),
			],
		],
		[
			'an explicit counterparty that starts with "To"',
			() => [
				row({counterpartyName: 'To Example Shop', transactionType: 'TRANSFER'}),
				row({counterpartyName: 'Example Shop'}),
			],
		],
		[
			'an outgoing transfer worded as incoming',
			() => [
				row({counterpartyName: null, description: 'From Example School', transactionType: 'TRANSFER'}),
				row({counterpartyName: 'Example School'}),
			],
		],
		[
			'free text beginning with "To" on a payment that is not a transfer',
			() => [
				row({counterpartyName: null, description: 'To Example Shop', transactionType: 'OTHER'}),
				row({counterpartyName: 'Example Shop'}),
			],
		],
		[
			'person transfers named like a company with different spacing',
			() => [
				sepaDebit('Alex Example AB', {category: 'TRANSFER_OUT'}),
				sepaDebit('ALEXEXAMPLEAB', {category: 'TRANSFER_OUT'}),
			],
		],
		[
			'structured names with different spacing but no legal form',
			() => [sepaDebit('Example Bar Stool'), sepaDebit('Example Barstool')],
		],
		[
			'structured names with different spacing and a trailing comma',
			() => [sepaDebit('Example Bar Stool,'), sepaDebit('Example Barstool')],
		],
		[
			'structured names with different spacing and the same processor tail',
			() => [sepaDebit('Example Bar Stool via Example Pay'), sepaDebit('Example Barstool via Example Pay')],
		],
		[
			'company-like free text without a structured record',
			() => [row({counterpartyName: 'Example Music AB'}), row({counterpartyName: 'EXAMPLEMUSICAB'})],
		],
		[
			'different payment purposes',
			() => [
				row({counterpartyName: 'Example School', category: 'EDUCATION'}),
				row({
					counterpartyName: null,
					description: 'To Example School',
					transactionType: 'TRANSFER',
					category: 'GROCERIES',
				}),
			],
		],
		[
			'a payee with mixed purposes',
			() => [
				row({counterpartyName: 'Example School', category: 'EDUCATION'}),
				row({counterpartyName: 'Example School', category: 'SHOPPING'}),
				row({
					counterpartyName: null,
					description: 'To Example School',
					transactionType: 'TRANSFER',
					category: 'EDUCATION',
				}),
			],
		],
		[
			'different currencies',
			() => [
				row({counterpartyName: 'Example Current Entity', currency: 'USD'}),
				row({
					counterpartyName: 'Example Former Entity',
					description: 'SEPA Overboeking Naam: Example Current Entity IBAN: NL91ABNA0417164300',
				}),
			],
		],
	])('keeps payees apart despite %s', (_label, rows) => {
		const [first, second] = identity(rows()).slice(-2);
		expect(first !== undefined && first === second).toBe(false);
	});

	it('keeps opposite directions apart', () => {
		const keys = identity([
			row({counterpartyName: 'Example Club'}),
			row({counterpartyName: 'Example Club', merchantKey: 'INCOME:example club'}),
		]);
		expect(keys).toEqual([undefined, undefined]);
	});

	it('marks one merchant key paid from several bank accounts, and nothing else', () => {
		const keys = identity([
			row({bankAccountId: 'account-1'}),
			row({bankAccountId: 'account-2'}),
			row({counterpartyName: 'Example Single Account'}),
		]);
		expect(keys).toEqual(['EXPENSE:example service', 'EXPENSE:example service', undefined]);
	});

	it('reads only the rows it is given and leaves them unchanged', () => {
		const rows = [sepaDebit('Example Media AB'), sepaDebit('EXAMPLEMEDIAAB')];
		const copy = structuredClone(rows);
		const result = inferRecurringIdentities(rows);
		expect(rows).toEqual(copy);
		expect(result.every((entry) => !('description' in entry) && !('counterpartyName' in entry))).toBe(true);
		expect(
			identity([row({counterpartyName: 'Example Media AB'}), row({counterpartyName: 'EXAMPLEMEDIAAB'})]),
		).toEqual([undefined, undefined]);
	});
});
