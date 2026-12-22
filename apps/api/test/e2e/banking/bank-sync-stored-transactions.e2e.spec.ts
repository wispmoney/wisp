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
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingBalance, EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {fetchedTransactions} from '../../utils/banking-utils';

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

	it('books a pending payment into the same row and keeps its category; only a changed description sets an AI or skipped row back to waiting for the model', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('pending-booked-session');
		const pending = {
			entry_reference: 'pending-booked-entry',
			transaction_amount: {amount: '12.50', currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status: 'PDNG',
			transaction_date: '2026-08-24',
			remittance_information: ['Example Shop card payment'],
		};
		const pendingAi = {
			...pending,
			entry_reference: 'pending-booked-ai-entry',
			remittance_information: ['Example Bakery card payment'],
		};
		const pendingSkipped = {
			...pending,
			entry_reference: 'pending-booked-skipped-entry',
			remittance_information: ['Example Kiosk card payment'],
		};
		expect(await synchronizeProviderRows(connection.id, [pending, pendingAi, pendingSkipped])).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 3,
		});
		const stored = await bankTransactionRepository.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pending.entry_reference,
		});
		const storedAi = await bankTransactionRepository.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pendingAi.entry_reference,
		});
		const storedSkipped = await bankTransactionRepository.findOneByOrFail({
			bankAccountId: bankAccount.id,
			entryReference: pendingSkipped.entry_reference,
		});
		expect(stored).toMatchObject({
			transactionStatus: 'PDNG',
			bookingDate: '2026-08-24',
			bookingDateFilled: true,
			valueDate: '2026-08-24',
			valueDateFilled: true,
		});
		await bankTransactionRepository.update(stored.id, {
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		await bankTransactionRepository.update(storedAi.id, {
			category: 'GROCERIES',
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
			categoryAppliedInputHash: storedAi.categoryInputHash,
		});
		await bankTransactionRepository.update(storedSkipped.id, {category: null, categoryStatus: 'SKIPPED'});
		const booked = {...pending, status: 'BOOK', booking_date: '2026-08-26', value_date: '2026-08-27'};
		const bookedAi = {...pendingAi, status: 'BOOK', booking_date: '2026-08-26', value_date: '2026-08-27'};
		const bookedSkipped = {...pendingSkipped, status: 'BOOK', booking_date: '2026-08-26', value_date: '2026-08-27'};
		expect(await synchronizeProviderRows(connection.id, [booked, bookedAi, bookedSkipped])).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		expect(await synchronizeProviderRows(connection.id, [booked, bookedAi, bookedSkipped])).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(3);
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(byId.get(stored.id)).toMatchObject({
			stableIdentityKey: stored.stableIdentityKey,
			transactionDate: '2026-08-24',
			bookingDate: '2026-08-26',
			bookingDateFilled: false,
			transactionStatus: 'BOOK',
			valueDate: '2026-08-27',
			valueDateFilled: false,
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(byId.get(storedAi.id)).toMatchObject({
			bookingDate: '2026-08-26',
			category: 'GROCERIES',
			categorySource: 'AI',
			categoryStatus: 'COMPLETED',
			categoryInputHash: storedAi.categoryInputHash,
		});
		expect(byId.get(storedSkipped.id)).toMatchObject({category: null, categoryStatus: 'SKIPPED'});
		const response = await verifiedAgent.get(`/bank-connections/${connection.id}/transactions`).expect(200);
		expect(response.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
			[stored.id, storedAi.id, storedSkipped.id].sort(),
		);

		const described = (row: typeof booked) => ({...row, remittance_information: ['Example Pharmacy card payment']});
		await synchronizeProviderRows(connection.id, [
			described(booked),
			described(bookedAi),
			described(bookedSkipped),
		]);
		const rechecked = await bankTransactionRepository.findOneByOrFail({id: storedAi.id});
		expect(rechecked).toMatchObject({category: 'GROCERIES', categorySource: 'AI', categoryStatus: 'PENDING'});
		expect(rechecked.categoryInputHash).not.toBe(storedAi.categoryInputHash);
		expect(await bankTransactionRepository.findOneByOrFail({id: storedSkipped.id})).toMatchObject({
			category: null,
			categoryStatus: 'PENDING',
		});
		expect(await bankTransactionRepository.findOneByOrFail({id: stored.id})).toMatchObject({
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
	});

	it('leaves a row the categorization worker holds unchanged on re-sync unless it becomes a currency exchange', async () => {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture('held-categorization-session', [
			{providerAccountId: 'sync-provider-account', identificationHash: 'hash-held-categorization'},
			{
				providerAccountId: 'sync-provider-account-gbp',
				identificationHash: 'hash-held-categorization-gbp',
				currency: 'GBP',
			},
		]);
		const [payment, exchange, added] = makeTransactions('held-categorization').map((transaction) => ({
			...transaction,
			creditDebitIndicator: 'DBIT' as const,
		}));
		const exchangeCredit: EnableBankingTransaction = {
			...exchange,
			providerTransactionId: 'provider-transaction-held-categorization-credit',
			entryReference: 'provider-entry-held-categorization-credit',
			currency: 'GBP',
			creditDebitIndicator: 'CRDT',
			description: 'Exchanged to GBP',
		};
		const synchronize = (
			eurTransactions: EnableBankingTransaction[],
			gbpTransactions: EnableBankingTransaction[],
		) => {
			getAccountBalances.mockResolvedValue([]);
			answerTransactionsByAccount({
				'sync-provider-account': eurTransactions,
				'sync-provider-account-gbp': gbpTransactions,
			});
			return synchronizeDue(connection.id);
		};
		expect(await synchronize([payment, exchange], [])).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});
		await bankTransactionRepository.update(
			{bankAccountId: bankAccounts[0].id},
			{categoryStatus: 'PROCESSING', categoryUpdatedAt: new Date()},
		);

		expect(
			await synchronize(
				[
					{...payment, description: 'Corrected provider description'},
					{...exchange, description: 'Exchanged to GBP'},
					added,
				],
				[exchangeCredit],
			),
		).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 2});

		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccounts[0].id});
		expect(rows).toHaveLength(3);
		expect(rows.find(({entryReference}) => entryReference === payment.entryReference)).toMatchObject({
			description: payment.description,
			financialEventType: null,
			categoryStatus: 'PROCESSING',
		});
		expect(rows.find(({entryReference}) => entryReference === exchange.entryReference)).toMatchObject({
			description: 'Exchanged to GBP',
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			categoryStatus: 'NOT_APPLICABLE',
		});
	});

	it.each([
		['different-reference pending payment', 'payment-b'],
		['missing-reference stale pending input', undefined],
		['same-reference stale pending input', 'payment-a'],
	])('reserves the booked owner identity key for %s', async (_scenario, entryReference) => {
		const {connection, bankAccount} = await createAuthorizedConnection('reserved-booked-key-session');
		const pending: EnableBankingTransaction = {
			...makeTransactions('reserved-booked-key')[0],
			providerTransactionId: undefined,
			entryReference: 'payment-a',
			transactionDate: undefined,
			valueDate: undefined,
			status: 'PDNG',
		};
		const synchronize = (transaction: EnableBankingTransaction) => synchronizeQueued(connection.id, [transaction]);
		expect(await synchronize(pending)).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 1});
		const stored = await bankTransactionRepository.findOneByOrFail({bankAccountId: bankAccount.id});
		await bankTransactionRepository.update(stored.id, {
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(await synchronize({...pending, status: 'BOOK', valueDate: '2026-08-27'})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		const booked = await bankTransactionRepository.findOneByOrFail({id: stored.id});
		expect(booked).toMatchObject({
			stableIdentityKey: stored.stableIdentityKey,
			transactionStatus: 'BOOK',
			valueDate: '2026-08-27',
			category: 'GROCERIES',
			categorySource: 'MANUAL',
			categoryStatus: 'COMPLETED',
		});
		expect(booked.stableIdentityGroupKey).not.toBe(stored.stableIdentityGroupKey);

		expect(await synchronize({...pending, entryReference})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});
		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		expect(rows).toHaveLength(2);
		expect(await bankTransactionRepository.findOneByOrFail({id: stored.id})).toEqual(booked);
		const newPending = rows.find(({id}) => id !== stored.id)!;
		expect(newPending).toMatchObject({
			entryReference: entryReference ?? null,
			transactionStatus: 'PDNG',
			valueDate: null,
			stableIdentityGroupKey: stored.stableIdentityGroupKey,
		});
		expect(newPending.stableIdentityKey).not.toBe(booked.stableIdentityKey);
		expect(await synchronize({...pending, entryReference})).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 0,
		});
		expect(await bankTransactionRepository.countBy({bankAccountId: bankAccount.id})).toBe(2);
		expect(await bankTransactionRepository.findOneByOrFail({id: stored.id})).toEqual(booked);
	});

	it('keeps the repeated pending payment the bank still sends when its twin books', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('ambiguous-pending-session');
		const pending: EnableBankingTransaction = {
			...makeTransactions('ambiguous-pending')[0],
			providerTransactionId: undefined,
			transactionDate: undefined,
			valueDate: undefined,
			status: 'PDNG',
		};
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([pending, pending]));
		expect(await app.get(BankingSyncService).synchronizeAutomatically(connection.id)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 2,
		});
		const stored = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		getAccountBalances.mockResolvedValueOnce(makeBalances());
		getAccountTransactions.mockResolvedValueOnce(
			fetchedTransactions([{...pending, status: 'BOOK', valueDate: '2026-08-27'}, pending]),
		);
		expect(await synchronizeDue(connection.id)).toMatchObject({
			status: 'SUCCEEDED',
			transactionsAdded: 1,
		});
		const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
		expect(rows.map(({transactionStatus}) => transactionStatus).sort()).toEqual(['BOOK', 'PDNG']);
		const stillPending = rows.find(({transactionStatus}) => transactionStatus === 'PDNG')!;
		expect(stored.map(({id}) => id)).toContain(stillPending.id);
		expect(stored.map(({id}) => id)).not.toContain(
			rows.find(({transactionStatus}) => transactionStatus === 'BOOK')!.id,
		);
	});

	it('removes pending rows missing from a complete fetch and keeps pending own transfers out of totals, so totals count each payment once', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('pending-lifecycle-session');
		const firstDay = addDays(dateInAppTimeZone(new Date()), -30);
		const day = (offset: number) => addDays(firstDay, offset);
		const savingsIban = 'GB33BUKB20201555555555';
		const holderName = 'Example Savings Holder';
		const {connection: savingsConnection, bankAccounts: savingsAccounts} = await createAuthorizedConnectionFixture(
			'pending-lifecycle-savings-session',
			[
				{
					providerAccountId: 'pending-lifecycle-savings',
					identificationHash: 'hash-pending-lifecycle-savings',
					iban: savingsIban,
					name: holderName,
				},
			],
			'Example Savings Bank',
		);
		const savingsLeg = await fixtures.createTransaction(savingsAccounts[0], {
			providerTransactionId: 'pending-lifecycle-savings-leg',
			amount: '40.00',
			creditDebitIndicator: 'CRDT',
			bookingDate: day(1),
			description: null,
		});
		const savingsReleasedLeg = await fixtures.createTransaction(savingsAccounts[0], {
			providerTransactionId: 'pending-lifecycle-savings-released-leg',
			amount: '60.00',
			creditDebitIndicator: 'CRDT',
			bookingDate: day(1),
			description: null,
		});
		const row = (
			reference: string,
			amount: string,
			status: string,
			bookingDate?: string,
			fields: Record<string, unknown> = {remittance_information: [`Example Shop ${reference}`]},
		) => ({
			entry_reference: reference,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status,
			transaction_date: firstDay,
			...(bookingDate ? {booking_date: bookingDate, value_date: bookingDate} : {}),
			...fields,
		});
		const booked = row('lifecycle-booked', '10.00', 'BOOK', firstDay);
		const hold = row('lifecycle-hold', '50.00', 'PDNG');
		const tipPending = row('lifecycle-tip', '20.00', 'PDNG');
		const tipBooked = row('lifecycle-tip', '23.00', 'BOOK', day(2));
		const transferPending = row('lifecycle-transfer', '40.00', 'PDNG', undefined, {
			creditor_account: {iban: savingsIban},
			remittance_information: ['Example savings top-up'],
		});
		const transferBooked = {
			...transferPending,
			entry_reference: 'lifecycle-transfer-booked',
			status: 'BOOK',
			booking_date: day(1),
			value_date: day(1),
		};
		const releasedTransferPending = row('lifecycle-released-transfer', '60.00', 'PDNG', undefined, {
			creditor_account: {iban: savingsIban},
			remittance_information: ['Example savings top-up, cancelled'],
		});
		const namedTransferPending = row('lifecycle-named-transfer', '15.00', 'PDNG', undefined, {
			creditor: {name: holderName},
		});
		const namedTransferBooked = {...namedTransferPending, status: 'BOOK', booking_date: day(1)};
		const cardPending = row('lifecycle-card', '5.00', 'PDNG', undefined, {
			creditor: {name: holderName},
			bank_transaction_code: {code: 'CCRD'},
		});
		const ownTransferState = async () =>
			Object.fromEntries(
				(await bankTransactionRepository.findBy({bankAccountId: bankAccount.id}))
					.filter(({entryReference}) => entryReference !== null && /transfer|card/.test(entryReference))
					.map(({entryReference, transactionStatus, ownTransferEvidence, ownTransferCounterpartId}) => [
						entryReference,
						{transactionStatus, ownTransferEvidence, ownTransferCounterpartId},
					]),
			);
		const totals = async () =>
			(
				await verifiedAgent
					.get('/bank-transactions/totals')
					.query({'filter[bankAccountIds][]': bankAccount.id})
					.expect(200)
			).body;
		const accounts = app.get(DataSource).getRepository(Account);
		await accounts.update({id: account.id}, {baseCurrency: 'EUR'});
		try {
			const firstFetch = [
				booked,
				hold,
				tipPending,
				transferPending,
				releasedTransferPending,
				namedTransferPending,
				cardPending,
			];
			const firstRun = await synchronizeProviderRows(connection.id, firstFetch);
			expect(firstRun).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 7});
			const coverage = async () => {
				const {syncCoveredFrom, syncCoveredThrough} = await bankAccountRepository.findOneByOrFail({
					id: bankAccount.id,
				});
				return [syncCoveredFrom, syncCoveredThrough];
			};
			expect(await coverage()).toEqual([day(1), firstRun!.requestedTo]);
			expect(await totals()).toMatchObject({count: 7, spending: '85.00', income: '0.00'});
			const releasedTransfer = await bankTransactionRepository.findOneByOrFail({
				bankAccountId: bankAccount.id,
				entryReference: 'lifecycle-released-transfer',
			});
			const pendingTransfer = await bankTransactionRepository.findOneByOrFail({
				bankAccountId: bankAccount.id,
				entryReference: 'lifecycle-transfer',
			});
			expect(await ownTransferState()).toEqual({
				'lifecycle-transfer': {
					transactionStatus: 'PDNG',
					ownTransferEvidence: 'IBAN',
					ownTransferCounterpartId: savingsLeg.id,
				},
				'lifecycle-released-transfer': {
					transactionStatus: 'PDNG',
					ownTransferEvidence: 'IBAN',
					ownTransferCounterpartId: savingsReleasedLeg.id,
				},
				'lifecycle-named-transfer': {
					transactionStatus: 'PDNG',
					ownTransferEvidence: 'NAME',
					ownTransferCounterpartId: null,
				},
				'lifecycle-card': {
					transactionStatus: 'PDNG',
					ownTransferEvidence: null,
					ownTransferCounterpartId: null,
				},
			});
			expect(await bankTransactionRepository.findOneByOrFail({id: savingsLeg.id})).toMatchObject({
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: pendingTransfer.id,
			});
			expect(await bankTransactionRepository.findOneByOrFail({id: savingsReleasedLeg.id})).toMatchObject({
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: releasedTransfer.id,
			});

			const unreadable = {entry_reference: 'lifecycle-unreadable', transaction_amount: {currency: 'EUR'}};
			await bankAccountRepository.update(bankAccount.id, {syncCoveredThrough: day(10)});
			expect(await synchronizeProviderRows(connection.id, [booked, unreadable])).toMatchObject({
				status: 'PARTIAL',
				transactionsAdded: 0,
			});
			expect(await totals()).toMatchObject({count: 7, spending: '85.00'});
			expect(await coverage()).toEqual([day(1), day(10)]);

			expect(
				await synchronizeProviderRows(connection.id, [
					booked,
					tipBooked,
					transferBooked,
					namedTransferBooked,
					cardPending,
				]),
			).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 2,
			});
			expect(getAccountTransactions.mock.lastCall?.[1]).toMatchObject({dateFrom: firstDay});
			expect(await coverage()).toEqual([firstDay, firstRun!.requestedTo]);
			const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccount.id});
			expect(rows.map(({amount, transactionStatus}) => [amount, transactionStatus]).sort()).toEqual([
				['-10.00000000', 'BOOK'],
				['-15.00000000', 'BOOK'],
				['-23.00000000', 'BOOK'],
				['-40.00000000', 'BOOK'],
				['-5.00000000', 'PDNG'],
			]);
			const bookedTransfer = rows.find(({entryReference}) => entryReference === 'lifecycle-transfer-booked')!;
			expect(await ownTransferState()).toEqual({
				'lifecycle-transfer-booked': {
					transactionStatus: 'BOOK',
					ownTransferEvidence: 'IBAN',
					ownTransferCounterpartId: savingsLeg.id,
				},
				'lifecycle-named-transfer': {
					transactionStatus: 'BOOK',
					ownTransferEvidence: 'NAME',
					ownTransferCounterpartId: null,
				},
				'lifecycle-card': {
					transactionStatus: 'PDNG',
					ownTransferEvidence: null,
					ownTransferCounterpartId: null,
				},
			});
			expect(await bankTransactionRepository.findOneByOrFail({id: savingsLeg.id})).toMatchObject({
				ownTransferEvidence: 'IBAN',
				ownTransferCounterpartId: bookedTransfer.id,
			});
			expect(await bankTransactionRepository.findOneByOrFail({id: savingsReleasedLeg.id})).toMatchObject({
				ownTransferEvidence: null,
				ownTransferCounterpartId: null,
			});
			expect(await totals()).toMatchObject({count: 5, spending: '38.00'});
		} finally {
			await accounts.update({id: account.id}, {baseCurrency: null});
			await bankConnectionRepository.delete({id: savingsConnection.id});
		}
	});

	it('keeps stored transaction ids when a re-sync adds rows, changes a reference or edits look-alike rows', async () => {
		const {connection, bankAccounts} = await createAuthorizedConnectionFixture('stable-id-session', [
			{
				providerAccountId: 'stable-id-account',
				identificationHash: 'hash-stable-id-account',
				currency: 'EUR',
				name: 'Jane Example',
			},
		]);
		const storedPayment: EnableBankingTransaction = {
			providerTransactionId: 'stable-id-stored',
			entryReference: 'entry-stable-id-stored',
			amount: '12.50',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-20',
			valueDate: '2026-08-20',
			description: 'Example Store',
		};
		const newPayment: EnableBankingTransaction = {
			...storedPayment,
			providerTransactionId: 'stable-id-new',
			entryReference: 'entry-stable-id-new',
			bookingDate: '2026-08-21',
			valueDate: '2026-08-21',
		};
		const lookAlikes: EnableBankingTransaction[] = [
			'Example Cafe',
			'Example Bakery',
			'Example Deli',
			'Example Florist',
		].map((counterpartyName) => ({
			amount: '3.50',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			bookingDate: '2026-08-22',
			valueDate: '2026-08-22',
			description: `Card payment ${counterpartyName}`,
			counterpartyName,
		}));

		try {
			getAccountBalances.mockResolvedValue([]);
			getAccountTransactions.mockResolvedValueOnce(fetchedTransactions([storedPayment, ...lookAlikes]));
			await app.get(BankingSyncService).synchronizeAutomatically(connection.id);
			const {id, createdAt} = await bankTransactionRepository.findOneByOrFail({
				providerTransactionId: storedPayment.providerTransactionId,
			});
			const lookAlikeIds = new Map(
				(await bankTransactionRepository.findBy({bankAccountId: bankAccounts[0].id, amount: '-3.50'})).map(
					(row) => [row.counterpartyName, row.id],
				),
			);
			// Enable Banking: sends no time of day.
			const sameDayOrder = async () => {
				const listed = await verifiedAgent
					.get(`/bank-connections/${connection.id}/transactions?limit=10`)
					.expect(200);
				return (listed.body.transactions as Array<{id: string}>).flatMap(({id}) =>
					[...lookAlikeIds].flatMap(([counterpartyName, lookAlikeId]) =>
						lookAlikeId === id ? [counterpartyName] : [],
					),
				);
			};
			const bankOrder = lookAlikes.map(({counterpartyName}) => counterpartyName);
			expect(await sameDayOrder()).toEqual(bankOrder);

			// Enable Banking: lists the newest booking first.
			getAccountTransactions.mockResolvedValueOnce(
				fetchedTransactions([newPayment, storedPayment, ...lookAlikes]),
			);
			await expect(synchronizeDue(connection.id)).resolves.toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 1,
			});

			expect(
				await bankTransactionRepository.findOneByOrFail({
					providerTransactionId: storedPayment.providerTransactionId,
				}),
			).toMatchObject({id, createdAt});
			const storedCount = await bankTransactionRepository.countBy({bankAccountId: bankAccounts[0].id});

			getAccountTransactions.mockResolvedValueOnce(
				fetchedTransactions([
					newPayment,
					{...storedPayment, entryReference: 'entry-stable-id-renamed'},
					...lookAlikes.toReversed().map((lookAlike) => ({
						...lookAlike,
						description: `${lookAlike.counterpartyName} 22.08 Exampletown`,
					})),
				]),
			);
			await expect(synchronizeDue(connection.id)).resolves.toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 0,
			});
			const rows = await bankTransactionRepository.findBy({bankAccountId: bankAccounts[0].id});
			expect(rows).toHaveLength(storedCount);
			expect(rows.find(({id: rowId}) => rowId === id)).toMatchObject({entryReference: 'entry-stable-id-renamed'});
			for (const [counterpartyName, lookAlikeId] of lookAlikeIds) {
				expect(rows.find(({id: rowId}) => rowId === lookAlikeId)).toMatchObject({
					counterpartyName,
					description: `${counterpartyName} 22.08 Exampletown`,
				});
			}
			expect(await sameDayOrder()).toEqual(bankOrder);
		} finally {
			await bankConnectionRepository.delete(connection.id);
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
