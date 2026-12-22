import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {
	BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
	BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES,
	BANK_TRANSACTION_FINANCIAL_EVENT_TYPES,
} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankAccountBalance} from '@modules/banking/sync/bank-account-balance.entity';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingBalance, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {createBankingOwner, fetchedTransactions} from '../../utils/banking-utils';

enableFileImportE2e();
enableOperatorAlertsE2e();

process.env.ENABLE_BANKING_API_URL = 'https://provider.example.test';
process.env.ENABLE_BANKING_APPLICATION_ID = 'test-only-placeholder';
process.env.ENABLE_BANKING_PRIVATE_KEY_B64 = Buffer.from(
	generateKeyPairSync('rsa', {modulusLength: 2048}).privateKey.export({type: 'pkcs8', format: 'pem'}),
).toString('base64');

describe('BankConnectionController', () => {
	let app: INestApplication;
	let httpServer: Server;
	let verifiedAgent: TestAgent;
	let account: Account;
	let fixtures: BankingFixtures;
	let bankConnectionRepository: Repository<BankConnection>;
	let bankAccountRepository: Repository<BankAccount>;
	let bankAccountBalanceRepository: Repository<BankAccountBalance>;
	let bankTransactionRepository: Repository<BankTransaction>;
	let redis: Redis;
	let enableBankingClient: EnableBankingClient;
	let getAspsps: jest.SpiedFunction<EnableBankingClient['getAspsps']>;
	let startAuthorization: jest.SpiedFunction<EnableBankingClient['startAuthorization']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;
	let getAccountBalances: jest.SpiedFunction<EnableBankingClient['getAccountBalances']>;
	let getAccountTransactions: jest.SpiedFunction<EnableBankingClient['getAccountTransactions']>;
	const sessionAccountIdsBySession = new Map<string, string[]>();

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		const seededAccount = await app.get(AccountService).findByEmail(VERIFIED_ACCOUNT_EMAIL);
		if (!seededAccount) throw new Error('Test account was not seeded.');
		account = seededAccount;

		fixtures = new BankingFixtures(app);
		bankConnectionRepository = fixtures.connections;
		bankAccountRepository = fixtures.bankAccounts;
		bankAccountBalanceRepository = fixtures.balances;
		bankTransactionRepository = fixtures.transactions;
		redis = app.get<Redis>(REDIS);
		enableBankingClient = app.get(EnableBankingClient);
		getAspsps = jest.spyOn(enableBankingClient, 'getAspsps');
		startAuthorization = jest.spyOn(enableBankingClient, 'startAuthorization');
		jest.spyOn(enableBankingClient, 'createSession');
		getSessionAccounts = jest.spyOn(enableBankingClient, 'getSessionAccounts');
		getSessionAccounts.mockImplementation(async (sessionId) => ({
			status: 'AUTHORIZED',
			accountIds: sessionAccountIdsBySession.get(sessionId) ?? [],
		}));
		getAccountBalances = jest.spyOn(enableBankingClient, 'getAccountBalances');
		getAccountTransactions = jest.spyOn(enableBankingClient, 'getAccountTransactions');
		jest.spyOn(enableBankingClient, 'deleteSession').mockResolvedValue(undefined);

		getAspsps.mockResolvedValue([
			{
				name: 'ABN AMRO',
				country: 'NL',
				maximumConsentValiditySeconds: 60 * 60 * 24 * 90,
			},
		]);
		startAuthorization.mockResolvedValue({
			url: 'https://auth.example.test/authorize',
			authorizationId: randomUUID(),
		});

		verifiedAgent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);

		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
	});

	beforeEach(async () => {
		await redis.del('banking:aspsp-catalog:NL');
	});

	afterAll(async () => {
		await bankConnectionRepository
			.createQueryBuilder()
			.delete()
			.where('accountId = :accountId', {accountId: account.id})
			.execute();
		jest.restoreAllMocks();
	});

	it('stores amounts already in the base currency when a sync saves them', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('same-currency-base-amount-session');
		const [euro, dollar] = makeTransactions('same-currency-base-amount');
		const foreign = {...dollar, currency: 'USD', instructedAmount: undefined, instructedCurrency: undefined};
		const accounts = app.get(DataSource).getRepository(Account);
		await accounts.update({id: account.id}, {baseCurrency: 'EUR'});
		try {
			expect(await synchronizeQueued(connection.id, [euro, foreign])).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 2,
			});
		} finally {
			await accounts.update({id: account.id}, {baseCurrency: null});
		}

		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		expect(rows.find(({currency}) => currency === 'EUR')).toMatchObject({
			amountInBaseCurrency: '-12.50',
			baseAmountMethod: 'SAME',
			baseAmountRateDate: null,
		});
		expect(rows.find(({currency}) => currency === 'USD')).toMatchObject({
			amountInBaseCurrency: null,
			baseAmountMethod: null,
		});
	});

	it('clears a stored base amount when a re-sync changes its conversion inputs', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('conversion-input-change-session');
		const [changing, unchanged] = makeTransactions('conversion-input-change');
		const synchronize = (transactions: EnableBankingTransaction[]) =>
			synchronizeQueued(connection.id, transactions);
		expect(await synchronize([changing, unchanged])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});
		const converted = {
			amountInBaseCurrency: '-11.00',
			baseAmountMethod: 'INSTRUCTED' as const,
			baseAmountRateDate: null,
		};
		await bankTransactionRepository.update({bankAccountId: bankAccount.id}, converted);

		const corrected = {...changing, instructedAmount: '13.00', instructedCurrency: 'EUR'};
		expect(await synchronize([corrected, unchanged])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 0});

		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(2);
		expect(rows.find(({entryReference}) => entryReference === changing.entryReference)).toMatchObject({
			instructedAmount: '13.00000000',
			instructedCurrency: 'EUR',
			amountInBaseCurrency: null,
			baseAmountMethod: null,
			baseAmountRateDate: null,
		});
		expect(rows.find(({entryReference}) => entryReference === unchanged.entryReference)).toMatchObject(converted);
	});

	it('writes converted amounts only to rows of the synced account, leaving another account’s to the conversion', async () => {
		const {owner, connection, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const otherBankAccount = await fixtures.createBankAccount(
			await fixtures.createConnection(owner, {aspspName: 'Example Bank'}),
		);
		const [incoming] = makeTransactions('scoped-write');
		const otherRow = await fixtures.createTransaction(otherBankAccount, {
			amount: '-6.00',
			amountInBaseCurrency: '-5.00',
			baseAmountMethod: null,
		});
		const otherRowBefore = await bankTransactionRepository.findOneByOrFail({id: otherRow.id});
		const writer = app.get(AccountHistoryWriterService);
		await writer.write(owner.id, {syncedConnectionIds: [connection.id]}, (write) =>
			writer.recordBankFetch(write, {
				bankAccount,
				connection,
				transactions: [incoming],
				fetchOptions: {strategy: 'default', dateFrom: incoming.bookingDate},
				succeeded: false,
				complete: false,
				fetchedThrough: dateInAppTimeZone(new Date()),
			}),
		);

		expect(await bankTransactionRepository.findOneByOrFail({id: otherRow.id})).toEqual(otherRowBefore);
		expect(await bankTransactionRepository.findBy({bankAccountId: bankAccount.id})).toEqual([
			expect.objectContaining({amount: '-12.50000000', amountInBaseCurrency: '-12.50', baseAmountMethod: 'SAME'}),
		]);
	});

	it('normalizes incoming currency codes before persisting a sync', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('canonical-codes-session');
		getAccountBalances.mockResolvedValueOnce(makeBalances().map((balance) => ({...balance, currency: ' eUr '})));
		getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([
				{
					...makeTransactions('canonical-codes')[0],
					amount: '12.50',
					currency: ' eUr ',
					creditDebitIndicator: 'DBIT',
					balanceAfterCurrency: ' eUr ',
					instructedCurrency: ' uSd ',
					exchangeRateUnitCurrency: ' uSd ',
				},
			]),
		);

		try {
			expect(await app.get(BankingSyncService).synchronizeAutomatically(connection.id)).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 1,
			});
			expect(await bankTransactionRepository.findOneByOrFail({bankAccountId: bankAccount.id})).toMatchObject({
				amount: '-12.50000000',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				balanceAfterCurrency: 'EUR',
				instructedCurrency: 'USD',
				exchangeRateUnitCurrency: 'USD',
			});
			const balances = await bankAccountBalanceRepository.findBy({bankAccountId: bankAccount.id});
			expect(balances).toHaveLength(2);
			expect(balances.map(({currency}) => currency)).toEqual(['EUR', 'EUR']);
			const response = await verifiedAgent
				.get('/bank-transactions')
				.query({
					'filter[bankAccountIds][]': bankAccount.id,
					'filter[cashFlows][]': 'SPENDING',
				})
				.expect(200);
			expect(response.body.total).toBe(1);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('stores the counterparty only from the party the direction names, so debits without a payee keep their own merchants', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('counterparty-party-session');
		const holder = {name: 'Example Account Holder'};
		const debit = (entry: string, amount: string, fields: Record<string, unknown>) => ({
			entry_reference: entry,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status: 'BOOK',
			booking_date: '2026-08-20',
			debtor: holder,
			...fields,
		});
		const rows = [
			debit('holder-only-fee', '1.50', {
				bank_transaction_code: {code: 'FEES', description: 'Example account fee'},
			}),
			debit('holder-only-withdrawal', '40.00', {remittance_information: ['Example cash withdrawal']}),
			debit('holder-only-bare', '2.00', {}),
			// Enable Banking: banks may pad or lowercase the direction code.
			debit('named-payee', '9.00', {credit_debit_indicator: ' dbit ', creditor: {name: 'Example Shop'}}),
			{
				entry_reference: 'named-payer',
				transaction_amount: {amount: '25.00', currency: 'EUR'},
				credit_debit_indicator: 'Crdt ',
				status: 'BOOK',
				booking_date: '2026-08-20',
				creditor: holder,
				debtor: {name: 'Example Employer'},
			},
		];

		try {
			expect(await synchronizeProviderRows(connection.id, rows)).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: rows.length,
			});
			const stored = await bankTransactionRepository.find({
				where: {bankAccountId: bankAccount.id},
				order: {entryReference: 'ASC'},
			});
			expect(
				stored.map(({entryReference, counterpartyName, description, displayDescription, merchantKey}) => ({
					entryReference,
					counterpartyName,
					description,
					displayDescription,
					merchantKey,
				})),
			).toEqual([
				{
					entryReference: 'holder-only-bare',
					counterpartyName: null,
					description: null,
					displayDescription: 'Transaction',
					merchantKey: null,
				},
				{
					entryReference: 'holder-only-fee',
					counterpartyName: null,
					description: 'Example account fee',
					displayDescription: 'Example account fee',
					merchantKey: 'EXPENSE:example account fee',
				},
				{
					entryReference: 'holder-only-withdrawal',
					counterpartyName: null,
					description: 'Example cash withdrawal',
					displayDescription: 'Example cash withdrawal',
					merchantKey: 'EXPENSE:example cash withdrawal',
				},
				{
					entryReference: 'named-payee',
					counterpartyName: 'Example Shop',
					description: null,
					displayDescription: 'Example Shop',
					merchantKey: 'EXPENSE:example shop',
				},
				{
					entryReference: 'named-payer',
					counterpartyName: 'Example Employer',
					description: null,
					displayDescription: 'Example Employer',
					merchantKey: 'INCOME:example employer',
				},
			]);
			const response = await verifiedAgent
				.get('/bank-transactions')
				.query({'filter[bankAccountIds][]': bankAccount.id})
				.expect(200);
			expect(response.body.total).toBe(rows.length);
			expect(JSON.stringify(response.body)).not.toContain(holder.name);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('synchronizes balances and transactions without exposing provider identifiers', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('sync-provider-session');
		await bankConnectionRepository.update(
			{id: connection.id},
			{nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'},
		);
		const balances = makeBalances();
		const transactions = makeTransactions('sync');
		const duplicateEntryReferenceDetails = {
			entryReference: transactions[0].entryReference,
			transactionDate: transactions[0].transactionDate,
			bookingDate: transactions[0].bookingDate,
			valueDate: transactions[0].valueDate,
			amount: transactions[0].amount,
			currency: transactions[0].currency,
			creditDebitIndicator: transactions[0].creditDebitIndicator,
			referenceNumber: 'reference-sync-1',
			referenceNumberScheme: 'RF',
		};
		transactions[1] = {...transactions[1], ...duplicateEntryReferenceDetails};
		getAccountBalances.mockResolvedValueOnce(balances);
		getAccountTransactions.mockResolvedValueOnce(fetchedTransactions(transactions));

		const firstResponse = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		if (!firstResponse) throw new Error('Expected automatic synchronization to run.');
		expect(firstResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				requestedFrom: null,
				accountsFetched: 1,
				balancesFetched: 2,
				transactionsFetched: 5,
				transactionsAdded: 5,
			}),
		);

		const persistedBalances = await bankAccountBalanceRepository.find({
			where: {bankAccountId: bankAccount.id},
			order: {balanceType: 'ASC'},
		});
		expect(persistedBalances).toHaveLength(2);

		const persistedTransactions = await bankTransactionRepository.find({
			where: {bankAccountId: bankAccount.id},
		});
		expect(persistedTransactions).toHaveLength(5);
		expect(new Set(persistedTransactions.map(({stableIdentityKey}) => stableIdentityKey)).size).toBe(5);
		expect(persistedTransactions.find(({creditDebitIndicator}) => creditDebitIndicator === 'DBIT')?.amount).toBe(
			'-12.50000000',
		);
		const firstPersistedTransaction = persistedTransactions.find(
			({referenceNumber}) => referenceNumber === 'reference-sync-0',
		);
		const secondPersistedTransaction = persistedTransactions.find(
			({referenceNumber}) => referenceNumber === 'reference-sync-1',
		);
		expect(firstPersistedTransaction).toBeDefined();
		expect(secondPersistedTransaction).toBeDefined();
		expect(firstPersistedTransaction?.stableIdentityGroupKey).toEqual(
			secondPersistedTransaction?.stableIdentityGroupKey,
		);
		expect(firstPersistedTransaction?.stableIdentityKey).not.toEqual(secondPersistedTransaction?.stableIdentityKey);
		if (!firstPersistedTransaction || !secondPersistedTransaction) {
			throw new Error('Expected the two repeated-reference transactions to persist.');
		}
		await bankTransactionRepository.update(
			{id: firstPersistedTransaction.id},
			{categorySource: 'MANUAL', categoryStatus: 'COMPLETED'},
		);
		await bankTransactionRepository.update(
			{id: secondPersistedTransaction.id},
			{categorySource: 'AI', categoryStatus: 'COMPLETED'},
		);
		expect(firstPersistedTransaction).toMatchObject({
			transactionDate: '2026-08-24',
			transactionType: 'CARD_PAYMENT',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			bankTransactionDescription: 'Card payment',
			displayDescription: 'Provider description 0',
			balanceAfterAmount: '110.95000000',
			balanceAfterCurrency: 'EUR',
			instructedAmount: '12.00000000',
			instructedCurrency: 'USD',
			exchangeRate: '0.923400000000000000',
			exchangeRateUnitCurrency: 'USD',
			exchangeRateType: 'SPOT',
			referenceNumber: 'reference-sync-0',
			referenceNumberScheme: 'RF',
		});

		const refreshedAccount = await bankAccountRepository.findOneBy({id: bankAccount.id});
		expect(refreshedAccount).toMatchObject({
			currentBalanceAmount: '123.45000000',
			currentBalanceType: 'AVAILABLE',
		});

		const safeConnectionsResponse = await verifiedAgent.get('/bank-connections').expect(200);
		const safeConnection = safeConnectionsResponse.body.find(({id}: {id: string}) => id === connection.id);
		expect(safeConnection).toMatchObject({
			syncStatus: 'SUCCEEDED',
			lastSyncedAt: firstResponse.finishedAt,
			lastSuccessfulSyncAt: firstResponse.finishedAt,
			createdAt: connection.createdAt.toISOString(),
		});
		expect(safeConnection.bankAccounts[0].latestBalances).toEqual(
			expect.arrayContaining([
				expect.objectContaining({balanceType: 'AVAILABLE', amount: '123.45000000', isPrimary: true}),
				expect.objectContaining({balanceType: 'BOOKED', amount: '120.00000000', isPrimary: false}),
			]),
		);
		expect(JSON.stringify(safeConnectionsResponse.body)).not.toContain('sync-provider-session');
		expect(JSON.stringify(safeConnectionsResponse.body)).not.toContain('sync-provider-account');

		const transactionsResponse = await verifiedAgent
			.get(`/bank-connections/${connection.id}/transactions?limit=5`)
			.expect(200);
		expect(transactionsResponse.body.transactions).toHaveLength(5);
		expect(JSON.stringify(transactionsResponse.body)).not.toContain('provider-transaction-sync');
		expect(JSON.stringify(transactionsResponse.body)).not.toContain('provider-entry-sync');
		expect(transactionsResponse.body.transactions[0]).not.toHaveProperty('bankAccountId');

		const priorFirstStableIdentityKey = firstPersistedTransaction.stableIdentityKey;
		const priorFirstStableIdentityGroupKey = firstPersistedTransaction.stableIdentityGroupKey;
		getAccountBalances.mockResolvedValueOnce(balances);
		const updatedTransactions = makeTransactions('sync');
		updatedTransactions[1] = {...updatedTransactions[1], ...duplicateEntryReferenceDetails};
		updatedTransactions[0] = {
			...updatedTransactions[0],
			providerTransactionId: 'provider-transaction-sync-0-refreshed',
			description: 'A'.repeat(81),
			counterpartyName: 'Updated Counterparty',
			bankTransactionDescription: 'Updated card payment',
			balanceAfterAmount: '111.95',
			referenceNumber: 'reference-sync-0-updated',
		};
		getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([updatedTransactions[1], updatedTransactions[0], ...updatedTransactions.slice(2)]),
		);
		await bankConnectionRepository.update(
			{id: connection.id},
			{nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'},
		);

		const secondResponse = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		if (!secondResponse) throw new Error('Expected the incremental automatic synchronization to run.');
		expect(secondResponse).toEqual(
			expect.objectContaining({
				status: 'SUCCEEDED',
				requestedFrom: expect.any(String),
				requestedTo: expect.any(String),
				transactionsAdded: 0,
			}),
		);
		expect(await bankTransactionRepository.count({where: {bankAccountId: bankAccount.id}})).toBe(5);
		expect(await bankAccountBalanceRepository.count({where: {bankAccountId: bankAccount.id}})).toBe(4);
		const unchangedDuplicateEntryReferenceTransaction = await bankTransactionRepository.findOneBy({
			bankAccountId: bankAccount.id,
			referenceNumber: 'reference-sync-1',
		});
		expect(unchangedDuplicateEntryReferenceTransaction?.id).toBe(secondPersistedTransaction?.id);
		const updatedTransaction = await bankTransactionRepository.findOneBy({
			bankAccountId: bankAccount.id,
			referenceNumber: 'reference-sync-0-updated',
		});
		expect(updatedTransaction?.id).toBe(firstPersistedTransaction?.id);
		expect(updatedTransaction).toMatchObject({
			stableIdentityKey: priorFirstStableIdentityKey,
			stableIdentityGroupKey: priorFirstStableIdentityGroupKey,
			providerTransactionId: 'provider-transaction-sync-0-refreshed',
			description: 'A'.repeat(81),
			displayDescription: 'Updated Counterparty',
			counterpartyName: 'Updated Counterparty',
			bankTransactionDescription: 'Updated card payment',
			balanceAfterAmount: '111.95000000',
			referenceNumber: 'reference-sync-0-updated',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(unchangedDuplicateEntryReferenceTransaction).toMatchObject({
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
		});
	});

	it('classifies currency exchange legs at any bank as internal non-category events and remains idempotent', async () => {
		const {connection} = await createAuthorizedConnectionFixture(
			'currency-exchange-session',
			[
				{
					providerAccountId: 'currency-exchange-eur-account',
					identificationHash: 'hash-currency-exchange-eur',
					currency: 'EUR',
				},
				{
					providerAccountId: 'currency-exchange-gbp-account',
					identificationHash: 'hash-currency-exchange-gbp',
					currency: 'GBP',
				},
			],
			'Synthetic Bank',
		);
		const sourceLeg: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-source',
			entryReference: 'entry-currency-exchange-source',
			amount: '10.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Exchanged to GBP',
			counterpartyName: undefined,
			remittanceInformation: undefined,
		};
		const targetLeg: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-target',
			entryReference: 'entry-currency-exchange-target',
			amount: '8.50',
			currency: 'GBP',
			creditDebitIndicator: 'CRDT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Exchanged to GBP',
			counterpartyName: undefined,
			remittanceInformation: undefined,
		};
		const ordinaryPayment: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-card-payment',
			entryReference: 'entry-currency-exchange-card-payment',
			amount: '3.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-19',
			valueDate: '2026-08-19',
			description: 'Card payment',
			bankTransactionCode: 'PMNT',
			bankTransactionSubCode: 'CARD',
			exchangeRate: '1.12',
			exchangeRateUnitCurrency: 'USD',
		};

		const lookalikeCredit: EnableBankingTransaction = {
			providerTransactionId: 'provider-currency-exchange-lookalike',
			entryReference: 'entry-currency-exchange-lookalike',
			amount: '25.00',
			currency: 'EUR',
			creditDebitIndicator: 'CRDT',
			status: 'BOOK',
			bookingDate: '2026-08-21',
			valueDate: '2026-08-21',
			description: 'Exchanged to EUR',
			counterpartyName: 'Example Sender',
			remittanceInformation: 'Exchanged to EUR',
		};

		try {
			getAccountBalances.mockResolvedValue([]);
			answerTransactionsByAccount({
				'currency-exchange-eur-account': [sourceLeg, ordinaryPayment, lookalikeCredit],
				'currency-exchange-gbp-account': [targetLeg],
			});

			const firstResponse = await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			expect(firstResponse).toEqual(
				expect.objectContaining({
					status: 'SUCCEEDED',
					transactionsFetched: 4,
					transactionsAdded: 4,
				}),
			);

			const persisted = await bankTransactionRepository.find({
				where: [
					{providerTransactionId: sourceLeg.providerTransactionId},
					{providerTransactionId: targetLeg.providerTransactionId},
					{providerTransactionId: ordinaryPayment.providerTransactionId},
				],
			});
			const exchangeRows = persisted.filter(
				({providerTransactionId}) =>
					providerTransactionId === sourceLeg.providerTransactionId ||
					providerTransactionId === targetLeg.providerTransactionId,
			);
			expect(exchangeRows).toHaveLength(2);
			expect(exchangeRows).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						providerTransactionId: sourceLeg.providerTransactionId,
						amount: '-10.00000000',
						currency: 'EUR',
						creditDebitIndicator: 'DBIT',
						financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
						financialEventSource: BANK_TRANSACTION_FINANCIAL_EVENT_SOURCES.RULE,
						financialEventRuleVersion: BANK_TRANSACTION_FINANCIAL_EVENT_RULE_VERSION,
						category: null,
						categoryStatus: 'NOT_APPLICABLE',
						categoryInputHash: expect.any(String),
					}),
					expect.objectContaining({
						providerTransactionId: targetLeg.providerTransactionId,
						amount: '8.50000000',
						currency: 'GBP',
						creditDebitIndicator: 'CRDT',
						financialEventType: 'CURRENCY_EXCHANGE',
						categoryStatus: 'NOT_APPLICABLE',
					}),
				]),
			);
			expect(
				persisted.find(
					({providerTransactionId}) => providerTransactionId === ordinaryPayment.providerTransactionId,
				),
			).toMatchObject({
				financialEventType: null,
				financialEventSource: null,
				categoryStatus: 'PENDING',
				categoryInputHash: expect.any(String),
				currencyExchangeCounterpartId: null,
			});

			expect(
				await bankTransactionRepository.findOneByOrFail({
					providerTransactionId: lookalikeCredit.providerTransactionId,
				}),
			).toMatchObject({financialEventType: null, categoryStatus: 'PENDING', currencyExchangeCounterpartId: null});

			const storedSource = exchangeRows.find(({currency}) => currency === 'EUR')!;
			const storedTarget = exchangeRows.find(({currency}) => currency === 'GBP')!;
			expect(storedSource.currencyExchangeCounterpartId).toBe(storedTarget.id);
			expect(storedTarget.currencyExchangeCounterpartId).toBe(storedSource.id);
			const detailResponse = await verifiedAgent.get(`/bank-transactions/${storedSource.id}`).expect(200);
			expect(detailResponse.body.currencyExchangeCounterpart).toEqual({
				id: storedTarget.id,
				bankName: 'Synthetic Bank',
				bankAccountName: expect.any(String),
				bankAccountAlias: null,
				amount: '8.50000000',
				currency: 'GBP',
				bookingDate: '2026-08-20',
			});
			const listResponse = await verifiedAgent
				.get('/bank-transactions')
				.query({'filter[financialEventTypes][]': 'CURRENCY_EXCHANGE'})
				.expect(200);
			expect(listResponse.body.transactions).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						id: storedTarget.id,
						currencyExchangeCounterpart: expect.objectContaining({id: storedSource.id, currency: 'EUR'}),
					}),
				]),
			);

			getAccountBalances.mockResolvedValue([]);
			answerTransactionsByAccount({
				'currency-exchange-eur-account': [sourceLeg, ordinaryPayment, lookalikeCredit],
				'currency-exchange-gbp-account': [targetLeg],
			});
			const secondResponse = await synchronizeDue(connection.id);
			expect(secondResponse).toEqual(
				expect.objectContaining({
					status: 'SUCCEEDED',
					transactionsFetched: 4,
					transactionsAdded: 0,
				}),
			);
			expect(
				await bankTransactionRepository.count({
					where: [
						{providerTransactionId: sourceLeg.providerTransactionId},
						{providerTransactionId: targetLeg.providerTransactionId},
					],
				}),
			).toBe(2);
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('links own-transfer legs after synchronization and unlinks them when a connection is removed', async () => {
		const revolutIban = 'GB82WEST12345698765432';
		const {connection: revolutConnection, bankAccounts: revolutAccounts} = await createAuthorizedConnectionFixture(
			'own-transfer-revolut-session',
			[
				{
					providerAccountId: 'own-transfer-revolut-eur',
					identificationHash: 'hash-own-transfer-revolut-eur',
					currency: 'EUR',
					iban: revolutIban,
					name: 'Jane Example',
				},
			],
			'Revolut',
		);
		const revolutLeg = await fixtures.createTransaction(revolutAccounts[0], {
			providerTransactionId: 'own-transfer-revolut-leg',
			amount: '250.00',
			creditDebitIndicator: 'CRDT',
			bookingDate: '2026-08-21',
			description: 'Payment from Jane Example',
		});
		const {connection: abnConnection} = await createAuthorizedConnectionFixture('own-transfer-abn-session', [
			{
				providerAccountId: 'own-transfer-abn-eur',
				identificationHash: 'hash-own-transfer-abn-eur',
				currency: 'EUR',
				name: 'Jane Example',
			},
		]);
		const abnLeg: EnableBankingTransaction = {
			providerTransactionId: 'own-transfer-abn-leg',
			entryReference: 'entry-own-transfer-abn-leg',
			amount: '250.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Online banking transfer',
			counterpartyIban: revolutIban,
		};
		const unrelatedPayment: EnableBankingTransaction = {
			...abnLeg,
			providerTransactionId: 'own-transfer-abn-unrelated',
			entryReference: 'entry-own-transfer-abn-unrelated',
			counterpartyIban: 'NL91ABNA0417164300',
		};

		getAccountBalances.mockResolvedValue([]);
		getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([abnLeg, unrelatedPayment]));
		await expect(app.get(BankingSyncService).synchronizeAutomatically(abnConnection.id)).resolves.toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});

		const storedAbnLeg = await bankTransactionRepository.findOneByOrFail({
			providerTransactionId: abnLeg.providerTransactionId,
		});
		expect(storedAbnLeg).toMatchObject({
			counterpartyIban: revolutIban,
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: revolutLeg.id,
		});
		expect(await bankTransactionRepository.findOneByOrFail({id: revolutLeg.id})).toMatchObject({
			ownTransferEvidence: 'IBAN',
			ownTransferCounterpartId: storedAbnLeg.id,
		});
		expect(
			await bankTransactionRepository.findOneByOrFail({
				providerTransactionId: unrelatedPayment.providerTransactionId,
			}),
		).toMatchObject({ownTransferEvidence: null, ownTransferCounterpartId: null});

		try {
			await verifiedAgent
				.patch(`/bank-transactions/${storedAbnLeg.id}/own-transfer`)
				.send({override: 'UNMARKED'})
				.expect(200);
			getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([abnLeg, unrelatedPayment]));
			await expect(synchronizeDue(abnConnection.id)).resolves.toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 0,
			});
			expect(await bankTransactionRepository.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
				ownTransferOverride: 'UNMARKED',
				ownTransferEvidence: null,
				ownTransferCounterpartId: null,
			});
			await verifiedAgent
				.patch(`/bank-transactions/${storedAbnLeg.id}/own-transfer`)
				.send({override: null})
				.expect(200);
			expect(await bankTransactionRepository.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: revolutLeg.id,
			});

			await verifiedAgent
				.delete(`/bank-connections/${revolutConnection.id}`)
				.send({confirmation: 'DELETE'})
				.expect(204);

			expect(await bankTransactionRepository.findOneByOrFail({id: storedAbnLeg.id})).toMatchObject({
				ownTransferEvidence: null,
				ownTransferCounterpartId: null,
			});
		} finally {
			await bankConnectionRepository.delete([abnConnection.id, revolutConnection.id]);
		}
	});

	it('recognizes own transfers from the account holder name at any bank', async () => {
		const holderName = 'Example Account Holder';
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture(
			'holder-name-bank-session',
			[{providerAccountId: 'holder-name-bank', identificationHash: 'hash-holder-name-bank', name: holderName}],
			'Example Bank',
		);
		const {connection: walletConnection, bankAccounts: walletAccounts} = await createAuthorizedConnectionFixture(
			'holder-name-wallet-session',
			[
				{
					providerAccountId: 'holder-name-wallet',
					identificationHash: 'hash-holder-name-wallet',
					name: 'EXAMPLE ACCOUNT HOLDER',
				},
			],
			'Example Wallet',
		);
		const walletLeg = await fixtures.createTransaction(walletAccounts[0], {
			providerTransactionId: 'holder-name-wallet-leg',
			amount: '80.00',
			creditDebitIndicator: 'CRDT',
			bookingDate: '2026-08-21',
			description: null,
			counterpartyName: holderName,
		});
		const row = (entry: string, direction: string, amount: string, fields: Record<string, unknown>) => ({
			entry_reference: entry,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: direction,
			status: 'BOOK',
			booking_date: '2026-08-20',
			...fields,
		});
		const rows = [
			row('to-connected-account', 'DBIT', '80.00', {
				creditor: {name: holderName},
				bank_transaction_code: {code: 'ICDT'},
			}),
			row('to-unconnected-account', 'DBIT', '30.00', {creditor: {name: 'example account holder'}}),
			row('transfer-wording', 'DBIT', '12.00', {remittance_information: [`To ${holderName}`]}),
			row('sepa-name-field', 'CRDT', '7.00', {
				remittance_information: [
					`SEPA Overboeking IBAN: DE89370400440532013000 BIC: TESTDEFF Naam: ${holderName} Omschrijving: x`,
				],
			}),
			row('card-payment', 'DBIT', '5.00', {
				creditor: {name: holderName},
				bank_transaction_code: {code: 'CCRD'},
			}),
			row('holder-own-side', 'DBIT', '4.00', {debtor: {name: holderName}}),
		];

		try {
			expect(await synchronizeProviderRows(connection.id, rows)).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: rows.length,
			});
			const stored = await bankTransactionRepository.find({
				where: {bankAccountId: bankAccounts[0].id},
				order: {entryReference: 'ASC'},
			});
			const legId = (entry: string) => stored.find(({entryReference}) => entryReference === entry)?.id;
			expect(
				stored.map(({entryReference, ownTransferEvidence, ownTransferCounterpartId}) => ({
					entryReference,
					ownTransferEvidence,
					ownTransferCounterpartId,
				})),
			).toEqual([
				{entryReference: 'card-payment', ownTransferEvidence: null, ownTransferCounterpartId: null},
				{entryReference: 'holder-own-side', ownTransferEvidence: null, ownTransferCounterpartId: null},
				{entryReference: 'sepa-name-field', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
				{
					entryReference: 'to-connected-account',
					ownTransferEvidence: 'NAME',
					ownTransferCounterpartId: walletLeg.id,
				},
				{entryReference: 'to-unconnected-account', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
				{entryReference: 'transfer-wording', ownTransferEvidence: 'NAME', ownTransferCounterpartId: null},
			]);
			expect(await bankTransactionRepository.findOneByOrFail({id: walletLeg.id})).toMatchObject({
				ownTransferEvidence: 'NAME',
				ownTransferCounterpartId: legId('to-connected-account'),
			});

			const response = await verifiedAgent
				.get('/bank-transactions')
				.query({'filter[bankAccountIds][]': bankAccounts[0].id})
				.expect(200);
			const treatments = Object.fromEntries(
				response.body.transactions.map(({id, cashFlowTreatment}: {id: string; cashFlowTreatment: string}) => [
					stored.find((transaction) => transaction.id === id)?.entryReference,
					cashFlowTreatment,
				]),
			);
			expect(treatments).toEqual({
				'card-payment': 'EXPENSE',
				'holder-own-side': 'EXPENSE',
				'sepa-name-field': 'INTERNAL',
				'to-connected-account': 'INTERNAL',
				'to-unconnected-account': 'INTERNAL',
				'transfer-wording': 'INTERNAL',
			});
		} finally {
			await bankConnectionRepository.delete([connection.id, walletConnection.id]);
		}
	});

	type BankAccountFixture = {
		providerAccountId: string;
		identificationHash: string;
		details?: string;
		currency?: string;
		iban?: string;
		name?: string;
	};

	async function synchronizeQueued(connectionId: string, transactions: EnableBankingTransaction[]) {
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		getAccountTransactions.mockResolvedValueOnce(fetchedTransactions(transactions));
		return synchronizeDue(connectionId);
	}

	async function synchronizeProviderRows(connectionId: string, rows: Array<Record<string, unknown>>) {
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		const transport = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
			const parsed = new URL(String(url));
			if (parsed.origin !== 'https://provider.example.test' || !parsed.pathname.endsWith('/transactions'))
				throw new Error('Unexpected provider request');
			return new Response(JSON.stringify({transactions: rows}), {status: 200});
		});
		getAccountTransactions.mockImplementationOnce((...args) =>
			EnableBankingClient.prototype.getAccountTransactions.call(enableBankingClient, ...args),
		);
		try {
			return await synchronizeDue(connectionId);
		} finally {
			transport.mockRestore();
		}
	}

	async function synchronizeDue(connectionId: string) {
		await bankConnectionRepository.update(connectionId, {
			nextSyncAt: new Date(Date.now() - 1),
			syncStatus: 'QUEUED',
		});
		return app.get(BankingSyncService).synchronizeAutomatically(connectionId);
	}

	async function createAuthorizedConnection(providerSessionId: string) {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture(providerSessionId, [
			{
				providerAccountId: 'sync-provider-account',
				identificationHash: `hash-${providerSessionId}`,
				details: 'Test account',
			},
		]);
		return {connection, bankAccount: bankAccounts[0]};
	}

	function answerTransactionsByAccount(transactionsByAccount: Record<string, EnableBankingTransaction[]>) {
		const answer = async (accountId: string) => fetchedTransactions(transactionsByAccount[accountId]);
		Object.keys(transactionsByAccount).forEach(() => getAccountTransactions.mockImplementationOnce(answer));
	}

	async function createAuthorizedConnectionFixture(
		providerSessionId: string,
		bankAccountFixtures: BankAccountFixture[],
		aspspName = 'ABN AMRO',
		owner: Pick<Account, 'id'> = account,
	) {
		const connection = await fixtures.createConnection(owner, {
			aspspName,
			providerSessionId: app.get(BankingEncryptionService).encrypt(providerSessionId),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
			nextSyncAt: new Date(Date.now() - 60 * 1000),
		});
		const bankAccounts = await fixtures.createBankAccounts(
			connection,
			bankAccountFixtures.map((bankAccount) => ({name: 'Sync account', ...bankAccount})),
		);
		sessionAccountIdsBySession.set(
			providerSessionId,
			bankAccounts.map((bankAccount) => bankAccount.providerAccountId),
		);
		return {connection, bankAccounts};
	}
});

function makeBalances(): EnableBankingBalance[] {
	return [
		{
			name: 'Available balance',
			balanceType: 'AVAILABLE',
			amount: '123.45',
			currency: 'EUR',
			lastChangeDateTime: '2026-08-26T12:00:00.000Z',
			referenceDate: '2026-08-26',
			lastCommittedTransaction: 'provider-entry-sync-last',
		},
		{
			name: 'Booked balance',
			balanceType: 'BOOKED',
			amount: '120.00',
			currency: 'EUR',
			referenceDate: '2026-08-26',
		},
	];
}

function makeTransactions(prefix: string): EnableBankingTransaction[] {
	return Array.from({length: 5}, (_, index) => ({
		providerTransactionId: `provider-transaction-${prefix}-${index}`,
		entryReference: `provider-entry-${prefix}-${index}`,
		merchantCategoryCode: '5411',
		amount: index === 0 ? '12.50' : '4.00',
		currency: 'EUR',
		creditDebitIndicator: index === 0 ? 'DBIT' : 'CRDT',
		status: 'BOOK',
		bookingDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		valueDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		description: `Provider description ${index}`,
		counterpartyName: `Counterparty ${index}`,
		remittanceInformation: `Payment ${index}`,
		transactionDate: index === 0 ? '2026-08-24' : `2026-08-${String(26 - index).padStart(2, '0')}`,
		bankTransactionCode: index === 0 ? 'PMNT' : undefined,
		bankTransactionSubCode: index === 0 ? 'CARD' : undefined,
		bankTransactionDescription: index === 0 ? 'Card payment' : undefined,
		balanceAfterAmount: index === 0 ? '110.95' : undefined,
		balanceAfterCurrency: index === 0 ? 'EUR' : undefined,
		instructedAmount: index === 0 ? '12.00' : undefined,
		instructedCurrency: index === 0 ? 'USD' : undefined,
		exchangeRate: index === 0 ? '0.9234' : undefined,
		exchangeRateUnitCurrency: index === 0 ? 'USD' : undefined,
		exchangeRateType: index === 0 ? 'SPOT' : undefined,
		referenceNumber: index === 0 ? 'reference-sync-0' : undefined,
		referenceNumberScheme: index === 0 ? 'RF' : undefined,
	}));
}
