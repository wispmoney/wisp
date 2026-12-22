import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import Redis from 'ioredis';
import {generateKeyPairSync, randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In, Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankTransactionFxRate} from '@modules/banking/amount-conversion/bank-transaction-fx-rate.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {enableFileImportE2e, enableOperatorAlertsE2e, getApp, loginAgent} from '../../setup/e2e.setup';
import {refusal} from '../../utils/refusal';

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
	let otherVerifiedAgent: TestAgent;
	let account: Account;
	let fixtures: BankingFixtures;
	let bankConnectionRepository: Repository<BankConnection>;
	let redis: Redis;
	let enableBankingClient: EnableBankingClient;
	let getAspsps: jest.SpiedFunction<EnableBankingClient['getAspsps']>;
	let startAuthorization: jest.SpiedFunction<EnableBankingClient['startAuthorization']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;
	const sessionAccountIdsBySession = new Map<string, string[]>();

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		const seededAccount = await app.get(AccountService).findByEmail(VERIFIED_ACCOUNT_EMAIL);
		if (!seededAccount) throw new Error('Test account was not seeded.');
		account = seededAccount;

		fixtures = new BankingFixtures(app);
		bankConnectionRepository = fixtures.connections;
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
		jest.spyOn(enableBankingClient, 'getAccountBalances');
		jest.spyOn(enableBankingClient, 'getAccountTransactions');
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
		otherVerifiedAgent = await loginAgent(httpServer, SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD);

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

	it('does not expose one account owner’s connections to another account', async () => {
		const response = await otherVerifiedAgent.get('/bank-connections').expect(200);
		expect(response.body).toEqual([]);
	});

	it('returns balances in the owner’s base currency from stored ECB rates', async () => {
		const fxRates = app.get(DataSource).getRepository(BankTransactionFxRate);
		const accounts = app.get(DataSource).getRepository(Account);
		const connection = await fixtures.createConnection(account);
		const [euro, dollar, pound, franc, unknown] = await fixtures.createBankAccounts(connection, [
			{currency: 'EUR', currentBalanceAmount: '123.45000000'},
			{currency: 'USD', currentBalanceAmount: '-100.00500000'},
			{currency: 'GBP', currentBalanceAmount: '-100.00000000'},
			{currency: 'CHF', currentBalanceAmount: '50.00000000'},
			{currency: 'USD', currentBalanceAmount: null},
		]);
		await fxRates.delete({currency: In(['USD', 'GBP', 'CHF'])});
		const rates = await fxRates.save([
			{currency: 'USD', rateDate: '2026-09-01', rateToEur: '1.2', provider: 'ECB'},
			{currency: 'USD', rateDate: '2026-09-02', rateToEur: '1.25', provider: 'ECB'},
			{currency: 'USD', rateDate: '2999-01-01', rateToEur: '9', provider: 'ECB'},
			{currency: 'GBP', rateDate: '2026-09-01', rateToEur: '0.8', provider: 'ECB'},
			{currency: 'GBP', rateDate: '2026-09-03', rateToEur: '0.85', provider: 'ECB'},
		]);
		const balancesOf = async () => {
			const response = await verifiedAgent.get('/bank-connections').expect(200);
			const listed = response.body.find(({id}: {id: string}) => id === connection.id);
			return {
				baseCurrency: listed.baseCurrency,
				accounts: Object.fromEntries(
					listed.bankAccounts.map(
						(bankAccount: {
							id: string;
							currentBalanceInBaseCurrency: string;
							baseCurrencyRateDate: string;
						}) => [
							bankAccount.id,
							[bankAccount.currentBalanceInBaseCurrency, bankAccount.baseCurrencyRateDate],
						],
					),
				),
			};
		};

		try {
			await accounts.update(
				{id: account.id},
				{baseCurrency: null, baseAmountsRevision: () => '"baseCurrencyRevision"'},
			);
			expect(await balancesOf()).toEqual({
				baseCurrency: null,
				accounts: {
					[euro.id]: [null, null],
					[dollar.id]: [null, null],
					[pound.id]: [null, null],
					[franc.id]: [null, null],
					[unknown.id]: [null, null],
				},
			});

			await accounts.update({id: account.id}, {baseCurrency: 'EUR'});
			expect(await balancesOf()).toEqual({
				baseCurrency: 'EUR',
				accounts: {
					[euro.id]: ['123.45', null],
					[dollar.id]: ['-80.00', '2026-09-02'],
					[pound.id]: ['-117.65', '2026-09-03'],
					[franc.id]: [null, null],
					[unknown.id]: [null, null],
				},
			});

			await accounts.update({id: account.id}, {baseCurrency: 'USD'});
			expect(await balancesOf()).toEqual({
				baseCurrency: 'USD',
				accounts: {
					[euro.id]: ['154.31', '2026-09-02'],
					[dollar.id]: ['-100.01', null],
					[pound.id]: ['-150.00', '2026-09-01'],
					[franc.id]: [null, null],
					[unknown.id]: [null, null],
				},
			});
		} finally {
			await accounts.update({id: account.id}, {baseCurrency: null});
			await fxRates.delete(rates.map(({id}) => id));
			await bankConnectionRepository.delete({id: connection.id});
		}
	});

	it('enforces ownership and UUID validation for transaction reads', async () => {
		const {connection} = await createAuthorizedConnection('transaction-access-check');
		const transactionPath = `/bank-connections/${connection.id}/transactions`;

		await otherVerifiedAgent.get(transactionPath).expect(404, refusal(404, 'connection_not_found'));
		await verifiedAgent.get('/bank-connections/not-a-uuid/transactions').expect(400);
	});

	it('validates representative transaction limits', async () => {
		const {connection} = await createAuthorizedConnection('limit-validation');

		try {
			for (const [limit, expectedStatus] of [
				['1', 200],
				['100', 200],
				['10oops', 400],
				['0', 400],
				['101', 400],
			] as const) {
				await verifiedAgent
					.get(`/bank-connections/${connection.id}/transactions`)
					.query({limit})
					.expect(expectedStatus);
			}
		} finally {
			await bankConnectionRepository.delete(connection.id);
		}
	});

	it('uses the default transaction limit when omitted', async () => {
		const {connection, bankAccount} = await createAuthorizedConnection('default-limit-validation');

		try {
			await fixtures.createTransactions(
				bankAccount,
				Array.from({length: 26}, (_, index) => ({description: `Default limit transaction ${index}`})),
			);

			const response = await verifiedAgent.get(`/bank-connections/${connection.id}/transactions`).expect(200);

			expect(response.body.total).toBe(26);
			expect(response.body.transactions).toHaveLength(25);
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
