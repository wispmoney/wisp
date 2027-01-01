import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import type {
	Account,
	BankAccount,
	BankConnection,
	BankTransactionCategoryImpact,
	BankTransactionsResponse,
	DataCoverage,
	ImportReminderList,
	TestBankDataRequest,
	TestBankDataResponse,
} from '@wisp/contracts';
import {INVALID_REQUEST_CODE} from '@wisp/contracts';
import sharp from 'sharp';

import {BankTransactionAmountConversionService} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.service';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, enableMerchantLogosE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectInvalidField} from '../../utils/auth-utils';
import {fetchedTransactions} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {createOwner} from '../../utils/owner';

const HOLDER = 'Jane Example';
const SAVINGS_IBAN = 'NL91ABNA0417164300';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

function withoutIdsAndTimes(value: unknown): unknown {
	const ids = new Map<string, string>();
	const json = JSON.stringify(value, (key, field: unknown) =>
		/At$/.test(key) || key === 'balanceSourceDate' ? undefined : field,
	).replace(UUID, (id) => {
		if (!ids.has(id)) ids.set(id, `id-${ids.size}`);
		return ids.get(id)!;
	});
	return JSON.parse(json);
}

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

	it('stores the same accounts, balances, rows, own transfers and coverage as a bank sync of the same fetch, with rows still waiting for a category', async () => {
		const today = new Date().toISOString().slice(0, 10);
		const current = '2026-08-24';
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await caller.agent
			.post('/test-data/bank-connections')
			.send({
				accounts: [
					{
						name: HOLDER,
						balance: '250.00',
						transactionsFetchedThrough: today,
						transactions: [
							{
								amount: '-200.00',
								bookingDate: current,
								counterpartyIban: SAVINGS_IBAN,
								description: 'Example savings',
							},
							{
								amount: '-12.50',
								bookingDate: null,
								transactionDate: '2026-08-25',
								pending: true,
								counterpartyName: 'Example Shop',
							},
							{
								amount: '-10.00',
								bookingDate: '2026-08-20',
								transactionDate: '2026-08-19',
								currency: 'USD',
								instructedAmount: '9.00',
								instructedCurrency: 'EUR',
								transactionType: 'CARD_PAYMENT',
								merchantCategoryCode: '5814',
								counterpartyName: 'Example Cafe',
							},
						],
					},
					{
						name: HOLDER,
						iban: SAVINGS_IBAN,
						transactionsFetchedThrough: today,
						transactions: [{amount: '200.00', bookingDate: current, counterpartyName: HOLDER}],
					},
				],
			} satisfies TestBankDataRequest)
			.expect(201);

		const synced = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		await app.get(BankSyncCapabilityService).setBankSync(synced.id, true);
		const fixtures = new BankingFixtures(app);
		const connection = await fixtures.createConnection(
			{id: synced.id},
			{
				providerSessionId: app.get(BankingEncryptionService).encrypt(`session-${synced.id}`),
				nextSyncAt: new Date(Date.now() - 60_000),
			},
		);
		const checking = await fixtures.createBankAccount(connection, {
			name: HOLDER,
			providerAccountId: `checking-${synced.id}`,
		});
		const savings = await fixtures.createBankAccount(connection, {
			name: HOLDER,
			iban: SAVINGS_IBAN,
			providerAccountId: `savings-${synced.id}`,
		});
		const fetched: Record<string, EnableBankingTransaction[]> = {
			[checking.providerAccountId]: [
				{
					amount: '200.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					bookingDate: current,
					valueDate: current,
					description: 'Example savings',
					counterpartyIban: SAVINGS_IBAN,
				},
				{
					amount: '12.50',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'PDNG',
					transactionDate: '2026-08-25',
					bookingDate: '2026-08-25',
					valueDate: '2026-08-25',
					bookingDateFilled: true,
					valueDateFilled: true,
					counterpartyName: 'Example Shop',
				},
				{
					amount: '10.00',
					currency: 'USD',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-08-19',
					bookingDate: '2026-08-20',
					valueDate: '2026-08-20',
					instructedAmount: '9.00',
					instructedCurrency: 'EUR',
					bankTransactionCode: 'CARD_PAYMENT',
					merchantCategoryCode: '5814',
					counterpartyName: 'Example Cafe',
				},
			],
			[savings.providerAccountId]: [
				{
					amount: '200.00',
					currency: 'EUR',
					creditDebitIndicator: 'CRDT',
					status: 'BOOK',
					bookingDate: current,
					valueDate: current,
					counterpartyName: HOLDER,
				},
			],
		};
		const client = app.get(EnableBankingClient);
		const bank = [
			jest.spyOn(client, 'getSessionAccounts').mockResolvedValue({
				status: 'AUTHORIZED',
				accountIds: [checking.providerAccountId, savings.providerAccountId],
			}),
			jest
				.spyOn(client, 'getAccountBalances')
				.mockImplementation(async (accountId) =>
					accountId === checking.providerAccountId
						? [{balanceType: 'ITAV', amount: '250.00', currency: 'EUR'}]
						: [],
				),
			jest
				.spyOn(client, 'getAccountTransactions')
				.mockImplementation(async (accountId) => fetchedTransactions(fetched[accountId])),
		];
		try {
			await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		} finally {
			bank.forEach((spy) => spy.mockRestore());
		}
		await app.get(BankTransactionAmountConversionService).convertOwner(synced.id);

		const stored = async ({agent}: typeof caller) => {
			const [{bankAccounts}] = (await agent.get('/bank-connections').expect(200)).body as BankConnection[];
			const {transactions} = (await agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse;
			const coverage = (await agent.get(`/bank-connections/coverage?asOf=${today}`).expect(200))
				.body as DataCoverage;
			const stillWaiting = transactions.map((row) =>
				row.categoryStatus === 'SKIPPED' ? {...row, categoryStatus: 'PENDING'} : row,
			);
			return withoutIdsAndTimes({
				bankAccounts: bankAccounts as BankAccount[],
				transactions: stillWaiting,
				coverage,
			});
		};
		const fromRoute = await stored(caller);
		expect(fromRoute).toEqual(await stored(synced));
		const {body: counts} = await caller.agent.get('/bank-transactions/review-counts').expect(200);
		expect(counts).toMatchObject({categorizing: 2, uncategorized: 0});
		expect(fromRoute).toMatchObject({
			bankAccounts: [expect.objectContaining({currentBalanceAmount: '250.00000000'}), expect.anything()],
			transactions: expect.arrayContaining([
				expect.objectContaining({ownTransfer: expect.objectContaining({evidence: 'IBAN'})}),
				expect.objectContaining({currency: 'USD', amountInBaseCurrency: '-9.00'}),
			]),
		});
	});

	it("stores the category state, dates, currencies, exchange rate, the bank's payment details, note, tags and account details a test sets, and a pending row with no booking date", async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const body: TestBankDataRequest = {
			bankName: 'Example Bank',
			accounts: [
				{
					alias: 'Household',
					iban: 'NL91ABNA0417164300',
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

	it('holds accounts from statement files, each imported with its rows, closing balance, last day and the bank the owner picked when the test says', async () => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const lastImported = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
		const data = (
			await caller.agent
				.post('/test-data/bank-connections')
				.send({
					statementFiles: true,
					accounts: [
						{name: 'Example Card', importedAt: lastImported},
						{name: 'Example Savings', bankName: 'Example Bank'},
						{
							name: 'Example Pocket',
							balance: '40.00',
							transactionsFetchedThrough: '2026-11-30',
							importedAt: '2026-12-01T09:00:00.000Z',
							transactions: [
								{amount: '-5.00', bookingDate: '2026-11-20'},
								{amount: '-7.00', bookingDate: '2026-11-25'},
							],
						},
					],
				} satisfies TestBankDataRequest)
				.expect(201)
		).body as TestBankDataResponse;
		expect(data.bankAccounts[2].transactionIds).toHaveLength(2);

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
			expect.objectContaining({
				bankAccountId: data.bankAccounts[2].id,
				lastImportedAt: '2026-12-01T09:00:00.000Z',
			}),
		]);
		expect(connection.bankAccounts[1]).toMatchObject({bankName: 'Example Bank'});
		expect(connection.bankAccounts[2]).toMatchObject({
			currentBalanceAmount: '40.00000000',
			balanceSource: 'file',
			balanceSourceDate: '2026-11-30',
		});
		const coverage = (await caller.agent.get('/bank-connections/coverage?asOf=2026-12-10').expect(200))
			.body as DataCoverage;
		expect(coverage.accounts).toContainEqual(
			expect.objectContaining({
				bankAccountId: data.bankAccounts[2].id,
				ranges: [{from: '2026-11-20', to: '2026-11-30'}],
			}),
		);
	});

	it.each<[string, TestBankDataRequest, string]>([
		['sync coverage with one end', {accounts: [{syncCoveredFrom: '2026-01-01'}]}, 'accounts.0.syncCoveredThrough'],
		[
			'sync coverage with only its last day',
			{accounts: [{syncCoveredThrough: '2026-01-31'}]},
			'accounts.0.syncCoveredFrom',
		],
		[
			"an owner's category choice without the category",
			{
				accounts: [
					{},
					{transactions: [{amount: '-1.00', bookingDate: '2026-11-01', categorySource: 'MANUAL'}]},
				],
			},
			'accounts.1.transactions.0.category',
		],
		[
			'sync coverage ending before the last fetched day',
			{
				accounts: [
					{
						syncCoveredFrom: '2026-01-01',
						syncCoveredThrough: '2026-06-30',
						transactionsFetchedThrough: '2026-07-31',
					},
				],
			},
			'accounts.0.transactionsFetchedThrough',
		],
		[
			'a pending row in a statement file',
			{
				statementFiles: true,
				accounts: [{transactions: [{amount: '-1.00', bookingDate: '2026-11-01', pending: true}]}],
			},
			'accounts.0.transactions.0.pending',
		],
		[
			"a statement row after the statement's last day",
			{
				statementFiles: true,
				accounts: [
					{
						transactionsFetchedThrough: '2026-10-31',
						transactions: [
							{amount: '-1.00', bookingDate: '2026-10-31'},
							{amount: '-1.00', bookingDate: '2026-11-01'},
						],
					},
				],
			},
			'accounts.0.transactions.1.bookingDate',
		],
		[
			'an import on a bank connection',
			{accounts: [{importedAt: '2026-11-01T00:00:00.000Z'}]},
			'accounts.0.importedAt',
		],
	])('refuses %s, which no bank fetch or import produces, and stores nothing', async (_, body, field) => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		const refused = await caller.agent.post('/test-data/bank-connections').send(body).expect(400);

		expect(refused.body).toMatchObject({code: INVALID_REQUEST_CODE, fields: [{field, rule: expect.any(String)}]});

		expect((await caller.agent.get('/bank-connections').expect(200)).body).toEqual([]);
	});

	it.each([
		['no accounts', {accounts: []}, 'accounts'],
		[
			'a row with neither a booking date nor a transaction date',
			{accounts: [{transactions: [{amount: '-1.00', bookingDate: null}]}]},
			'accounts.0.transactions.0.bookingDate',
		],
		['a sync time on a day that does not exist', {syncedAt: '2026-02-30T00:00:00Z', accounts: [{}]}, 'syncedAt'],
		[
			'a logo that is not base64',
			{
				accounts: [
					{
						transactions: [
							{
								amount: '-1.00',
								bookingDate: '2026-11-01',
								merchant: {brand: 'Example Shop', logo: 'not base64!'},
							},
						],
					},
				],
			},
			'accounts.0.transactions.0.merchant.logo',
		],
	])('refuses a request with %s and stores nothing', async (_, body, field) => {
		const caller = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);

		expectInvalidField(await caller.agent.post('/test-data/bank-connections').send(body).expect(400), field);

		expect((await caller.agent.get('/bank-connections').expect(200)).body).toEqual([]);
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

it('makes only the caller an operator', async () => {
	const caller = await createOwner();
	const bystander = await createOwner();
	await caller.agent.post('/test-data/operator').expect(204);
	for (const [{agent}, isOperator] of [
		[caller, true],
		[bystander, false],
	] as const) {
		const {body} = await agent.get('/accounts/me').expect(200);
		expect((body as Account).isOperator).toBe(isOperator);
	}
});
