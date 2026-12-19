import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import type {
	BankConnection,
	BankTransactionCategoryImpact,
	BankTransactionsResponse,
	DataCoverage,
	ImportReminderList,
	TestBankDataRequest,
	TestBankDataResponse,
} from '@wisp/contracts';
import sharp from 'sharp';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const HOLDER = 'Jane Example';
const SAVINGS_IBAN = 'NL91ABNA0417164300';

enableFileImportE2e();
enableMerchantLogosE2e();

describe('Test-mode bank data', () => {
	let app: INestApplication;

	beforeAll(() => {
		app = getApp();
		app.get(ConfigService).set('MERCHANT_LOGOS_CACHED_ONLY', true);
	});

	it('creates a connection, its accounts and their transactions for the caller only, with bank-sync labels', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const bystander = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const body: TestBankDataRequest = {
			accounts: [
				{
					name: HOLDER,
					transactions: [
						{amount: '-200.00', bookingDate: '2026-08-24', counterpartyIban: SAVINGS_IBAN},
						{amount: '-12.50', bookingDate: '2026-08-25', pending: true, description: 'Example Shop'},
					],
				},
				{
					name: HOLDER,
					iban: SAVINGS_IBAN,
					transactions: [{amount: '200.00', bookingDate: '2026-08-24', counterpartyName: HOLDER}],
				},
				{},
			],
		};

		const created = await caller.agent.post('/test-data/bank-connections').send(body).expect(201);
		const data = created.body as TestBankDataResponse;

		const connections = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connections).toEqual([
			expect.objectContaining({
				id: data.connectionId,
				status: 'AUTHORIZED',
				baseCurrency: 'EUR',
				bankAccounts: data.bankAccounts.map(({id}) => expect.objectContaining({id, currency: 'EUR'})),
			}),
		]);
		expect(data.bankAccounts.map(({transactionIds}) => transactionIds.length)).toEqual([2, 1, 0]);

		const [[transferOut, pending], [transferIn]] = data.bankAccounts.map(({transactionIds}) => transactionIds);
		const rows = ((await caller.agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse)
			.transactions;
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(rows).toHaveLength(3);
		expect(byId.get(transferOut)).toMatchObject({
			amount: '-200.00000000',
			currency: 'EUR',
			amountInBaseCurrency: '-200.00',
			bookingDate: '2026-08-24',
			transactionStatus: 'BOOK',
			transactionType: 'OTHER',
			creditDebitIndicator: 'DBIT',
			ownTransfer: {evidence: 'IBAN', counterpart: expect.objectContaining({id: transferIn})},
		});
		expect(byId.get(transferIn)).toMatchObject({creditDebitIndicator: 'CRDT', counterpartyName: HOLDER});
		expect(byId.get(pending)).toMatchObject({
			transactionStatus: 'PDNG',
			description: 'Example Shop',
			ownTransfer: null,
		});

		expect((await bystander.agent.get('/bank-connections').expect(200)).body).toEqual([]);
		expect((await bystander.agent.get('/bank-transactions').expect(200)).body).toMatchObject({
			transactions: [],
			total: 0,
		});
	});

	it("stores the category state, dates, currencies, exchange rate, the bank's payment details, note, tags and account details a test sets, and a pending row with no booking date", async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const body: TestBankDataRequest = {
			bankName: 'Example Bank',
			accounts: [
				{
					alias: 'Household',
					maskedIdentifier: 'NL** **** **** 4300',
					transactions: [
						{
							amount: '-10.00',
							bookingDate: '2026-11-10',
							transactionDate: '2026-11-08',
							description: 'Example Shop',
							category: 'NEEDS_REVIEW',
							categoryStatus: 'COMPLETED',
							categorySource: 'AI',
							categorySuggestions: ['GROCERIES', 'EATING_OUT'],
							note: 'Example note',
							leftOutOfTotals: true,
							tags: [
								{name: 'Example trip', color: 'teal'},
								{name: 'Example home', color: 'pink'},
							],
						},
						{
							amount: '-10.00',
							bookingDate: '2026-11-09',
							currency: 'USD',
							instructedAmount: '9.00',
							instructedCurrency: 'EUR',
							exchangeRate: '0.900000000000000000',
							exchangeRateUnitCurrency: 'USD',
							exchangeRateType: 'SPOT',
							transactionType: 'CARD_PAYMENT',
							merchantCategoryCode: '5814',
							bankTransactionDescription: 'Card payment',
							balanceAfterAmount: '100.50',
							balanceAfterCurrency: 'USD',
							referenceNumber: 'example-reference',
							referenceNumberScheme: 'RF',
							category: null,
							categoryStatus: 'PENDING',
							categoryWaitingUntil: '2027-01-15',
							tags: [{name: 'Example trip', color: 'teal'}],
						},
						{amount: '-30.00', bookingDate: '2026-11-09', currency: 'CHF'},
						{amount: '-5.00', bookingDate: null, transactionDate: '2026-11-10', pending: true},
					],
				},
				{isActive: false},
			],
		};

		const data = (await caller.agent.post('/test-data/bank-connections').send(body).expect(201))
			.body as TestBankDataResponse;

		const [connection] = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connection).toMatchObject({
			aspspName: 'Example Bank',
			bankAccounts: [
				expect.objectContaining({alias: 'Household', maskedIdentifier: 'NL** **** **** 4300', isActive: true}),
				expect.objectContaining({alias: null, isActive: false}),
			],
		});
		const [[reviewed, waiting, unconverted, unbooked]] = data.bankAccounts.map(
			({transactionIds}) => transactionIds,
		);
		const rows = ((await caller.agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse)
			.transactions;
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(byId.get(reviewed)).toMatchObject({
			date: '2026-11-08',
			transactionDate: '2026-11-08',
			bookingDate: '2026-11-10',
			category: 'NEEDS_REVIEW',
			categoryStatus: 'COMPLETED',
			categorySource: 'AI',
			categorySuggestions: ['GROCERIES', 'EATING_OUT'],
			note: 'Example note',
			leftOutOfTotals: true,
			tags: [
				expect.objectContaining({name: 'Example home', color: 'pink'}),
				expect.objectContaining({name: 'Example trip', color: 'teal'}),
			],
		});
		expect(byId.get(waiting)).toMatchObject({
			currency: 'USD',
			amountInBaseCurrency: '-9.00',
			exchangeRate: '0.900000000000000000',
			exchangeRateUnitCurrency: 'USD',
			exchangeRateType: 'SPOT',
			transactionType: 'CARD_PAYMENT',
			merchantCategoryCode: '5814',
			providerTransactionDescription: 'Card payment',
			balanceAfterAmount: '100.50000000',
			balanceAfterCurrency: 'USD',
			referenceNumber: 'example-reference',
			referenceNumberScheme: 'RF',
			category: null,
			categoryStatus: 'PENDING',
			categoryWaitingUntil: '2027-01-15',
			tags: [expect.objectContaining({name: 'Example trip', color: 'teal'})],
		});
		expect(byId.get(unconverted)).toMatchObject({currency: 'CHF', amountInBaseCurrency: null});
		expect(byId.get(unbooked)).toMatchObject({
			date: '2026-11-10',
			bookingDate: null,
			transactionStatus: 'PDNG',
		});
	});

	it('stores rows the way a bank sync does, so correcting one offers its category for the same merchant’s other rows', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const shop = {
			amount: '-10.00',
			description: 'Example Shop',
			category: 'GROCERIES',
			categoryStatus: 'COMPLETED',
			categorySource: 'AI',
		} as const;
		const data = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({
					accounts: [
						{
							transactions: [
								{...shop, bookingDate: '2026-11-10'},
								{...shop, bookingDate: '2026-11-09'},
								{...shop, bookingDate: '2026-11-08', description: 'Example Cafe'},
							],
						},
					],
				} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;
		const [[corrected, sameShop]] = data.bankAccounts.map(({transactionIds}) => transactionIds);

		const impact = (
			await caller.agent
				.get(`/bank-transactions/${corrected}/category-impact`)
				.query({category: 'SHOPPING'})
				.expect(200)
		).body as BankTransactionCategoryImpact;

		expect(impact).toMatchObject({
			action: 'APPLY',
			category: 'SHOPPING',
			total: 1,
			transactions: [expect.objectContaining({id: sameShop, category: 'GROCERIES'})],
		});
	});

	it("sets the bank's country, an account's currency and type, the days bank sync covered and a payment's bank reference, which file import reads", async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const data = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({
					bankCountry: 'DE',
					accounts: [
						{
							iban: SAVINGS_IBAN,
							currency: 'GBP',
							cashAccountType: 'SVGS',
							syncCoveredFrom: '2026-01-01',
							syncCoveredThrough: '2026-06-30',
							transactions: [
								{
									amount: '-20.00',
									bookingDate: '2026-07-10',
									entryReference: 'BANK-REF-1',
								},
							],
						},
					],
				} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;

		const [connection] = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connection).toMatchObject({
			id: data.connectionId,
			aspspCountry: 'DE',
			lastSuccessfulSyncAt: expect.any(String),
			bankAccounts: [expect.objectContaining({currency: 'GBP', cashAccountType: 'SVGS'})],
		});
		const statement = camt053([
			{
				iban: SAVINGS_IBAN,
				currency: 'GBP',
				entries: [
					{amount: '5.00', bookingDate: '2026-03-02'},
					{amount: '20.00', indicator: 'DBIT', bookingDate: '2026-07-10', reference: 'FILE-REF-9'},
				],
			},
		]);
		const imported = await caller.agent
			.post('/bank-imports')
			.attach('files', Buffer.from(statement), 'statement.xml')
			.expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 0, rowsNotInBank: 1, rowsDoubtful: 1});
	});

	it('sets the last day bank sync fetched, so the days from the first row through it count as covered', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await caller.agent
			.post('/test-data/bank-connections')
			.send({
				accounts: [
					{
						transactionsFetchedThrough: '2026-10-31',
						transactions: [{amount: '-12.00', bookingDate: '2026-10-20'}],
					},
				],
			} satisfies TestBankDataRequest)
			.expect(201);

		const coverage = (await caller.agent.get('/bank-connections/coverage?asOf=2026-11-01').expect(200))
			.body as DataCoverage;
		expect(coverage.lastCoveredDay).toBe('2026-10-31');
		expect(coverage.accounts).toEqual([
			expect.objectContaining({source: 'sync', ranges: [{from: '2026-10-20', to: '2026-10-31'}]}),
		]);
	});
	it("sets when the bank last synced, the connection's state and consent, and the balance and visibility of an account, or that it never synced", async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const data = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({
					syncedAt: '2026-10-14T09:00:00.000Z',
					status: 'EXPIRED',
					syncStatus: 'RATE_LIMITED',
					consentValidUntil: '2026-10-20T00:00:00.000Z',
					accounts: [{balance: '2184.60'}, {balance: '-15.00', hidden: true}],
				} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;

		const [connection] = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connection).toMatchObject({
			id: data.connectionId,
			status: 'EXPIRED',
			syncStatus: 'RATE_LIMITED',
			consentValidUntil: '2026-10-20T00:00:00.000Z',
			lastSyncedAt: '2026-10-14T09:00:00.000Z',
			lastSuccessfulSyncAt: '2026-10-14T09:00:00.000Z',
		});
		expect(connection.bankAccounts).toEqual([
			expect.objectContaining({
				currentBalanceAmount: '2184.60000000',
				currentBalanceInBaseCurrency: '2184.60',
				balanceUpdatedAt: '2026-10-14T09:00:00.000Z',
				isHidden: false,
			}),
			expect.objectContaining({currentBalanceAmount: '-15.00000000', isHidden: true}),
		]);

		const neverSynced = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({syncedAt: null, accounts: [{}]} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;
		const connections = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connections.find(({id}) => id === neverSynced.connectionId)).toMatchObject({
			lastSyncedAt: null,
			lastSuccessfulSyncAt: null,
		});
	});

	it('holds accounts from statement files, each last imported when the test says', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const lastImported = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
		const data = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({
					statementFiles: true,
					accounts: [{name: 'Example Card', importedAt: lastImported}, {name: 'Example Savings'}],
				} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;

		const [connection] = (await caller.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(connection).toMatchObject({
			id: data.connectionId,
			provider: 'file',
			syncStatus: 'IDLE',
			consentValidUntil: null,
			lastSyncedAt: null,
		});
		const {reminders} = (await caller.agent.get('/import-reminders').expect(200)).body as ImportReminderList;
		expect(reminders).toEqual([
			expect.objectContaining({
				bankAccountId: data.bankAccounts[0].id,
				lastImportedAt: lastImported,
				outOfDate: true,
			}),
			expect.objectContaining({bankAccountId: data.bankAccounts[1].id, lastImportedAt: null, outOfDate: false}),
		]);
	});

	it("names a row's merchant and stores its brand's logo, which the caller's rows of that brand show until a later image replaces it", async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const logo = async (background: string) =>
			(
				await sharp({create: {width: 128, height: 128, channels: 4, background}})
					.png()
					.toBuffer()
			).toString('base64');
		const send = async (image: string) =>
			(
				await caller.agent
					.post('/test-data/bank-connections')
					.send({
						accounts: [
							{
								transactions: [
									{
										amount: '-24.50',
										bookingDate: '2026-09-11',
										description: 'Example Market',
										merchant: {brand: 'Example Market', logo: image},
									},
									{amount: '-3.00', bookingDate: '2026-09-12', description: 'Example Bakery'},
								],
							},
						],
					} satisfies TestBankDataRequest)
					.expect(201)
			).body as TestBankDataResponse;
		const logoUrls = async () =>
			(
				(await caller.agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse
			).transactions.map(
				({displayDescription, merchantLogoUrl}) => [displayDescription, merchantLogoUrl] as const,
			);

		const first = await logo('#cc3322');
		await send(first);
		const shown = new Map(await logoUrls());
		expect(shown.get('Example Bakery')).toBeNull();
		const market = shown.get('Example Market')!;
		expect(market).toMatch(/^\/merchant-logos\//);
		const served = await caller.agent.get(market).buffer(true).expect(200);
		expect((served.body as Buffer).toString('base64')).toBe(first);

		await send(await logo('#2233cc'));
		const urls = (await logoUrls()).filter(([name]) => name === 'Example Market').map(([, url]) => url);
		expect(urls).toHaveLength(2);
		expect(new Set(urls).size).toBe(1);
		expect(urls[0]).not.toBe(market);
	});
});
