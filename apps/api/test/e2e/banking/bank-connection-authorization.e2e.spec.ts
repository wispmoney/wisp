import {jest} from '@jest/globals';
import {Logger} from '@nestjs/common';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {DataSource, In} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {Account} from '@modules/account/account.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankingAuthorizationStateService} from '@modules/banking/connections/banking-authorization-state.service';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	answerSession,
	authorizeBank,
	bankSession,
	connectBank,
	connectThroughBank,
	connectionsOf,
	finishedSyncs,
	mockBankProvider,
	returnFromBank,
	sampleTransactions,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {listenOnLoopback} from '../../utils/http-server';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdSyncLease, syncLeaseHeld, syncLeaseRequested} from '../../utils/sync-lease';
import {lockWaits, waitFor} from '../../utils/wait-utils';

enableFileImportE2e();

describe('Connecting a bank', () => {
	let provider: BankProvider;
	let redis: Redis;
	let connectionRows: BankingRepositories['connectionRows'];
	let accountRows: BankingRepositories['accountRows'];

	beforeAll(() => {
		({connectionRows, accountRows} = bankingRepositories());
		redis = getApp().get<Redis>(REDIS);
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('validates the requested ASPSP', async () => {
		const {agent} = await createOwner();
		await agent.post('/bank-connections/authorize').send({aspspName: 'ABN AMRO', aspspCountry: 'NLD'}).expect(400);

		provider.getAspsps.mockResolvedValueOnce([]);
		await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Unknown Bank', aspspCountry: 'NL'})
			.expect(400, refusal(400, 'bank_unavailable'));
	});

	it('lists supported ASPSPs without exposing provider metadata', async () => {
		const {agent} = await createOwner();
		provider.getAspsps.mockResolvedValueOnce([
			{
				name: 'Revolut',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/Revolut/',
				maximumConsentValiditySeconds: 86_400,
			},
			{
				name: 'Nordea',
				country: 'FI',
				logoUrl: 'https://enablebanking.com/brands/FI/Nordea/',
				maximumConsentValiditySeconds: 86_400,
			},
			{name: 'Revolut', country: 'NL', maximumConsentValiditySeconds: 86_400},
			{
				name: 'ABN AMRO',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/ABN-AMRO/',
				maximumConsentValiditySeconds: 86_400,
			},
		]);

		const response = await agent.get('/bank-connections/aspsps').expect(200);

		expect(response.body).toEqual([
			{
				name: 'Nordea',
				country: 'FI',
				logoUrl: 'https://enablebanking.com/brands/FI/Nordea/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/FI/Tm9yZGVh'},
			},
			{
				name: 'ABN AMRO',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/ABN-AMRO/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/QUJOIEFNUk8'},
			},
			{
				name: 'Revolut',
				country: 'NL',
				logoUrl: 'https://enablebanking.com/brands/NL/Revolut/',
				logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/UmV2b2x1dA'},
			},
		]);
		expect(JSON.stringify(response.body)).not.toContain('maximumConsentValiditySeconds');
	});

	it('returns a sanitized error when supported ASPSPs cannot be loaded', async () => {
		const {agent} = await createOwner();
		provider.getAspsps.mockRejectedValueOnce(new EnableBankingClientError('secret-provider-error'));

		const response = await agent.get('/bank-connections/aspsps').expect(502, refusal(502, 'banks_unavailable'));

		expect(response.body.message).toBe("Couldn't load the list of banks.");
		expect(JSON.stringify(response.body)).not.toContain('secret-provider-error');
	});

	it('persists a successful authorization without exposing sensitive provider values', async () => {
		const {id: ownerId, agent} = await createOwner();
		const sessionId = 'provider-session-success';
		answerSession(
			provider,
			'one-time-provider-code',
			bankSession(sessionId, [
				{
					uid: 'provider-account-success',
					identificationHash: 'stable-account-hash-success',
					name: 'Joe',
					details: 'Main account',
					currency: ' eUr ',
					cashAccountType: 'CACC',
					usage: 'PRIV',
				},
			]),
		);

		const authorizationResponse = await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'ABN AMRO', aspspCountry: 'NL'})
			.expect(201);
		const state = provider.startAuthorization.mock.calls.at(-1)?.[0].state;
		expect(authorizationResponse.body).toEqual({authorizationUrl: 'https://auth.example.test/authorize'});
		expect(state).toEqual(expect.any(String));

		await returnFromBank({state, code: 'one-time-provider-code'}, 'connected');

		const connection = await connectionRows.findOne({
			where: {account: {id: ownerId}},
			order: {createdAt: 'DESC'},
		});
		if (!connection) throw new Error('Bank connection was not persisted.');
		const bankAccount = await accountRows.findOne({
			where: {bankConnection: {id: connection.id}},
		});

		expect(connection.status).toBe('AUTHORIZED');
		expect(connection.providerSessionId).toBeDefined();
		expect(connection.providerSessionId).not.toBe(sessionId);
		expect(bankAccount).toMatchObject({
			providerAccountId: 'provider-account-success',
			identificationHash: 'stable-account-hash-success',
			currency: 'EUR',
			name: 'Joe',
			details: 'Main account',
		});
		expect(bankAccount?.currentBalanceAmount).toBeNull();

		const response = await agent.get('/bank-connections').expect(200);
		expect(response.body).toEqual([
			expect.objectContaining({
				id: connection.id,
				status: 'AUTHORIZED',
				bankAccounts: [
					expect.objectContaining({
						name: 'Joe',
						currency: 'EUR',
					}),
				],
			}),
		]);
		expect(JSON.stringify(response.body)).not.toContain('providerSessionId');
		expect(JSON.stringify(response.body)).not.toContain('stable-account-hash-success');
		expect(JSON.stringify(response.body)).not.toContain('provider-account-success');
	});

	it('handles cancellation and prevents callback replay', async () => {
		const owner = await createOwner();
		const cancelledState = await authorizeBank(owner.agent, provider);

		await returnFromBank(
			{state: cancelledState, error: 'access_denied', error_description: 'do not persist this'},
			'cancelled',
		);

		const cancelledConnection = await connectionRows.findOne({
			where: {account: {id: owner.id}},
			order: {createdAt: 'DESC'},
		});
		expect(cancelledConnection?.status).toBe('CANCELLED');

		const successfulResponse = await owner.agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'ABN AMRO', aspspCountry: 'NL'})
			.expect(201);
		const successfulState = provider.startAuthorization.mock.calls.at(-1)?.[0].state;
		answerSession(
			provider,
			'replay-test-code',
			bankSession('provider-session-replay-test', [
				{uid: 'provider-account-replay-test', identificationHash: 'hash-replay-test', currency: 'EUR'},
			]),
		);

		await returnFromBank({state: successfulState, code: 'replay-test-code'}, 'connected');

		const successfulConnection = await connectionRows.findOne({
			where: {account: {id: owner.id}, status: 'AUTHORIZED'},
			order: {createdAt: 'DESC'},
		});
		if (!successfulConnection) throw new Error('Successful authorization connection was not persisted.');
		const encryptedProviderSessionId = successfulConnection.providerSessionId;

		await returnFromBank({state: successfulState, code: 'replay-test-code'}, 'error');
		expect(successfulResponse.body).toEqual({authorizationUrl: 'https://auth.example.test/authorize'});

		const replayedConnection = await connectionRows.findOneBy({
			id: successfulConnection.id,
			accountId: owner.id,
		});
		expect(replayedConnection).toMatchObject({
			status: 'AUTHORIZED',
			providerSessionId: encryptedProviderSessionId,
			authorizationStateHash: null,
		});
	});

	it('refuses a connection whose bank shares no accounts and keeps its refused consent close until a sweep closes it', async () => {
		const owner = await createOwner();
		provider.deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'provider-session-no-accounts')
				throw new EnableBankingClientError('provider_unavailable', 503);
		});
		const state = await authorizeBank(owner.agent, provider);
		answerSession(
			provider,
			'no-accounts-code',
			bankSession('provider-session-no-accounts', [{identificationHash: 'hash-without-uid', currency: 'EUR'}]),
		);

		await returnFromBank({state, code: 'no-accounts-code'}, 'no_accounts');

		expect(await pendingProviderDeletes(getApp(), 'provider-session-no-accounts')).toHaveLength(1);
		provider.deleteSession.mockResolvedValue(undefined);
		await sweepPendingProviderDeletes(getApp());
		const closes = provider.deleteSession.mock.calls.filter(
			([sessionId]) => sessionId === 'provider-session-no-accounts',
		);
		expect(closes).toHaveLength(2);
		expect(await pendingProviderDeletes(getApp(), 'provider-session-no-accounts')).toEqual([]);
		const attempt = await connectionRows.findOne({where: {account: {id: owner.id}}});
		expect(attempt).toMatchObject({status: 'FAILED', providerSessionId: null, authorizationStateHash: null});
		expect(await accountRows.count({where: {bankConnection: {id: attempt?.id, accountId: owner.id}}})).toBe(0);
		const listed = await owner.agent.get('/bank-connections').expect(200);
		expect(listed.body).toEqual([]);
	});

	it.each([
		{failure: 'the refusal cannot be saved at once', updateFails: false, status: 'FAILED'},
		{
			failure: 'neither the refusal nor the failed attempt can be saved',
			updateFails: true,
			status: 'PENDING_AUTHORIZATION',
		},
	] as const)(
		'keeps the refused close of a bank that shares no accounts when $failure',
		async ({updateFails, status}) => {
			const {id: ownerId, agent} = await createOwner();
			const sessionId = `provider-session-unsaved-${status}`;
			const state = await authorizeBank(agent, provider);
			provider.deleteSession.mockImplementation(async (closed) => {
				if (closed === sessionId) throw new EnableBankingClientError('provider_unavailable', 503);
			});
			provider.createSession.mockImplementationOnce(async () => {
				const unavailable = new Error('lock timeout');
				jest.spyOn(getApp().get(DataSource), 'transaction').mockRejectedValueOnce(unavailable);
				if (updateFails) jest.spyOn(connectionRows, 'update').mockRejectedValueOnce(unavailable);
				return bankSession(sessionId, [{identificationHash: 'hash-without-uid', currency: 'EUR'}]);
			});

			await returnFromBank({state, code: 'no-accounts-code'}, 'no_accounts');

			expect(provider.deleteSession.mock.calls.map(([closed]) => closed)).toEqual([sessionId]);
			expect(await pendingProviderDeletes(getApp(), sessionId)).toHaveLength(1);
			expect(await connectionRows.findBy({accountId: ownerId})).toEqual([
				expect.objectContaining({status, providerSessionId: null}),
			]);
		},
	);

	it('rejects an expired authorization state and leaves a newer authorization pending', async () => {
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		await authorizeBank(agent, provider);
		const [expired, newer] = await connectionsOf(ownerId, 'PENDING_AUTHORIZATION');

		await redis.expire(`banking:authorization:${state}`, 1);
		await waitFor(
			() => redis.exists(`banking:authorization:${state}`),
			(stored) => stored === 0,
		);

		await returnFromBank({state, code: 'expired-provider-code'}, 'error');
		expect(provider.createSession).not.toHaveBeenCalledWith('expired-provider-code');

		expect(await connectionRows.findOneByOrFail({id: expired.id})).toMatchObject({
			status: 'FAILED',
			authorizationStateHash: null,
		});
		expect(await connectionRows.findOneByOrFail({id: newer.id})).toEqual(newer);
	});

	it('reports a state the callback consumed before the authorization id was stored as consumed', async () => {
		const authorizationStates = getApp().get(BankingAuthorizationStateService);
		const state = await authorizationStates.create({
			accountId: randomUUID(),
			connectionId: randomUUID(),
			aspspName: 'ABN AMRO',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});

		await expect(authorizationStates.consumeWithStatus(state)).resolves.toMatchObject({status: 'consumed'});
		await expect(authorizationStates.setAuthorizationId(state, 'late-authorization-id')).rejects.toMatchObject({
			code: 'state_consumed',
		});
	});

	it('stores the authorization id without extending the state expiry', async () => {
		const authorizationStates = getApp().get(BankingAuthorizationStateService);
		const state = await authorizationStates.create({
			accountId: randomUUID(),
			connectionId: randomUUID(),
			aspspName: 'ABN AMRO',
			aspspCountry: 'NL',
			replacesConnectionId: null,
		});
		const stateKey = `banking:authorization:${state}`;

		await redis.expire(stateKey, 120);
		await authorizationStates.setAuthorizationId(state, 'stored-authorization-id');

		expect(JSON.parse((await redis.get(stateKey)) ?? '{}')).toMatchObject({
			authorizationId: 'stored-authorization-id',
		});
		const ttl = await redis.ttl(stateKey);
		expect(ttl).toBeGreaterThan(0);
		expect(ttl).toBeLessThanOrEqual(120);
	});

	it.each([
		{code: 'ASPSP_ERROR', logged: 'ASPSP_ERROR'},
		{code: 'invalid_provider_response', logged: 'invalid_provider_response'},
		{code: 'secret-provider-error', logged: 'provider_failed'},
		{code: 'Invalid account for user@example.com', logged: 'provider_failed'},
	])('marks a connection failed when the bank refuses its session with $code, logged as $logged', async (refused) => {
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		provider.createSession.mockRejectedValueOnce(new EnableBankingClientError(refused.code, 400));
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await returnFromBank({state, code: 'provider-failure-code'}, 'error');

		const connections = await connectionRows.findBy({accountId: ownerId});
		expect(connections).toEqual([
			expect.objectContaining({status: 'FAILED', authorizationStateHash: null, providerSessionId: null}),
		]);
		const logged = warn.mock.calls
			.map(([message]) => String(message))
			.filter((message) => message.startsWith('Enable Banking authorization failed'));
		expect(logged).toEqual([`Enable Banking authorization failed: ${refused.logged}`]);
	});

	it('rolls back the connection transaction when bank-account persistence fails', async () => {
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		provider.createSession.mockResolvedValueOnce(
			bankSession('provider-session-rollback-test', [
				{
					uid: 'provider-account-before-failure',
					identificationHash: 'stable-account-before-failure',
					currency: 'EUR',
				},
				{
					uid: 'provider-account-invalid',
					identificationHash: 'stable-account-invalid',
					currency: 'USDD',
				},
			]),
		);

		await returnFromBank({state, code: 'rollback-test-code'}, 'error');

		const connection = await connectionRows.findOne({
			where: {account: {id: ownerId}},
			order: {createdAt: 'DESC'},
		});
		if (!connection) throw new Error('Bank connection was not persisted.');

		expect(connection.status).toBe('FAILED');
		expect(connection.providerSessionId).toBeNull();
		expect(await accountRows.count({where: {bankConnection: {id: connection.id}}})).toBe(0);
	});

	it('merges re-authorization into the existing connection and fetches each account from its own window', async () => {
		const {id: ownerId, agent} = await createOwner();
		await connectThroughBank(
			agent,
			provider,
			bankSession('provider-session-reauth-original', [
				{
					uid: 'provider-account-original',
					identificationHash: 'stable-account-reauth',
					iban: 'NL91ABNA0417164300',
					currency: 'EUR',
				},
				{uid: 'provider-account-dormant', identificationHash: 'stable-account-dormant', currency: 'EUR'},
			]),
		);
		const [originalConnection] = await connectionsOf(ownerId, 'AUTHORIZED');
		const [firstRun] = await finishedSyncs(originalConnection.id);
		const fetchWindows = () =>
			provider.getAccountTransactions.mock.calls.map(([accountId, options]) => [accountId, options]);
		expect(fetchWindows()).toHaveLength(2);
		expect(fetchWindows()).toEqual(
			expect.arrayContaining([
				['provider-account-original', {strategy: 'longest'}],
				['provider-account-dormant', {strategy: 'longest'}],
			]),
		);
		const originalBankAccount = await accountRows.findOne({
			where: {bankConnection: {id: originalConnection.id}, providerAccountId: 'provider-account-original'},
		});
		if (!originalBankAccount) throw new Error('Bank account was not persisted.');
		expect(originalBankAccount.iban).toBe('NL91ABNA0417164300');
		expect(originalBankAccount.transactionsFetchedThrough).toBe(firstRun.requestedTo);
		expect(originalBankAccount).toMatchObject({
			syncCoveredFrom: firstRun.requestedTo,
			syncCoveredThrough: firstRun.requestedTo,
		});
		// PSD2: banks serve older history only with the user present.
		const dormantFetchedThrough = addDays(firstRun.requestedTo!, -200);
		await accountRows.update(
			{bankConnection: {id: originalConnection.id}, providerAccountId: 'provider-account-dormant'},
			{
				transactionsFetchedThrough: dormantFetchedThrough,
				syncCoveredFrom: addDays(dormantFetchedThrough, -60),
				syncCoveredThrough: dormantFetchedThrough,
			},
		);
		provider.getAccountTransactions.mockClear();
		const dormantEarliestRow = addDays(firstRun.requestedTo!, -80);
		provider.getAccountTransactions.mockImplementation(async (accountId) =>
			fetchedTransactions(
				accountId === 'provider-account-dormant'
					? [
							{
								...sampleTransactions('dormant')[0],
								bookingDate: dormantEarliestRow,
								valueDate: dormantEarliestRow,
							},
						]
					: [],
			),
		);

		await connectThroughBank(
			agent,
			provider,
			bankSession(
				'provider-session-reauth-refreshed',
				[
					{
						// Enable Banking: rotates the session-scoped uid; the identification hash is stable.
						uid: 'provider-account-rotated',
						identificationHash: 'stable-account-reauth',
						currency: 'EUR',
					},
					{uid: 'provider-account-dormant', identificationHash: 'stable-account-dormant', currency: 'EUR'},
					{uid: 'provider-account-added', identificationHash: 'stable-account-added', currency: 'EUR'},
				],
				new Date(Date.now() + 180 * 86_400_000).toISOString(),
			),
		);
		await finishedSyncs(originalConnection.id, 2);
		expect(fetchWindows()).toHaveLength(3);
		expect(fetchWindows()).toEqual(
			expect.arrayContaining([
				['provider-account-rotated', {strategy: 'default', dateFrom: addDays(firstRun.requestedTo!, -7)}],
				['provider-account-dormant', {strategy: 'longest', dateFrom: addDays(dormantFetchedThrough, -7)}],
				['provider-account-added', {strategy: 'longest'}],
			]),
		);

		const authorizedConnections = await connectionsOf(ownerId, 'AUTHORIZED');
		expect(authorizedConnections).toHaveLength(1);
		expect(authorizedConnections[0].id).toBe(originalConnection.id);
		expect(authorizedConnections[0].consentValidUntil?.getTime()).toBeGreaterThan(
			originalConnection.consentValidUntil?.getTime() ?? 0,
		);

		const refreshedBankAccounts = await accountRows.find({
			where: {bankConnection: {id: originalConnection.id}},
		});
		expect(refreshedBankAccounts).toHaveLength(3);
		const refreshedBankAccount = refreshedBankAccounts.find(({id}) => id === originalBankAccount.id);
		expect(refreshedBankAccount?.providerAccountId).toBe('provider-account-rotated');
		expect(refreshedBankAccount?.identificationHash).toBe('stable-account-reauth');
		expect(refreshedBankAccount?.iban).toBe('NL91ABNA0417164300');
		const today = firstRun.requestedTo!;
		const coverage = (providerAccountId: string) => {
			const bankAccount = refreshedBankAccounts.find(
				(candidate) => candidate.providerAccountId === providerAccountId,
			);
			return [bankAccount?.syncCoveredFrom, bankAccount?.syncCoveredThrough];
		};
		expect(coverage('provider-account-rotated')).toEqual([addDays(today, -7), today]);
		expect(coverage('provider-account-dormant')).toEqual([addDays(dormantEarliestRow, 1), today]);
		expect(coverage('provider-account-added')).toEqual([today, today]);
	});

	it('keeps the live connection untouched and lists only it when re-authorization is cancelled, fails, shares no accounts or is left open', async () => {
		const {owner, connection} = await connectBank(provider);
		const encryptedSessionId = connection.providerSessionId;

		const cancelledState = await authorizeBank(owner.agent, provider);
		await returnFromBank({state: cancelledState, error: 'access_denied'}, 'cancelled');
		const failedState = await authorizeBank(owner.agent, provider);
		await returnFromBank({state: failedState, error: 'server_error'}, 'error');
		const noAccountsState = await authorizeBank(owner.agent, provider);
		answerSession(provider, 'reauth-no-accounts-code', bankSession('provider-session-reauth-no-accounts', []));
		await returnFromBank({state: noAccountsState, code: 'reauth-no-accounts-code'}, 'no_accounts');
		expect(provider.deleteSession).toHaveBeenCalledWith(
			'provider-session-reauth-no-accounts',
			expect.any(AbortSignal),
		);
		await authorizeBank(owner.agent, provider);

		const liveConnection = await connectionRows.findOneBy({id: connection.id, accountId: owner.id});
		expect(liveConnection).toMatchObject({status: 'AUTHORIZED', providerSessionId: encryptedSessionId});
		expect(await accountRows.count({where: {bankConnection: {id: connection.id, accountId: owner.id}}})).toBe(1);
		const attempts = await connectionRows.find({
			where: {account: {id: owner.id}, status: In(['CANCELLED', 'FAILED', 'PENDING_AUTHORIZATION'])},
		});
		expect(attempts.map(({status}) => status).sort()).toEqual([
			'CANCELLED',
			'FAILED',
			'FAILED',
			'PENDING_AUTHORIZATION',
		]);

		const listed = await owner.agent.get('/bank-connections').expect(200);
		expect(listed.body.map(({id}: {id: string}) => id)).toEqual([connection.id]);
	});

	it('refreshes the newest of two expired connections to the bank on re-authorization, leaving the older one and any added after it started unchanged', async () => {
		const owner = await createOwner();
		const createExpiredConnection = async () =>
			connectBank(provider, {
				owner,
				status: 'EXPIRED',
				consentValidUntil: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
			});
		const {connection: olderConnection} = await createExpiredConnection();
		const {connection: newestConnection, bankAccount: newestAccount} = await createExpiredConnection();

		const state = await authorizeBank(owner.agent, provider);
		const {connection: addedConnection} = await createExpiredConnection();
		const consentValidUntil = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
		answerSession(
			provider,
			'revive-code',
			bankSession(
				'provider-session-revived',
				[
					{
						uid: 'provider-account-revived',
						identificationHash: newestAccount.identificationHash,
						currency: 'EUR',
					},
				],
				consentValidUntil.toISOString(),
			),
		);
		const untouchedBankAccounts = () =>
			accountRows.find({
				where: {bankConnection: {id: In([olderConnection.id, addedConnection.id])}},
				order: {id: 'ASC'},
			});
		const bankAccountsBefore = await untouchedBankAccounts();
		expect(bankAccountsBefore).toHaveLength(2);
		await returnFromBank({state, code: 'revive-code'}, 'connected');

		const authorizedConnections = await connectionRows.find({
			where: {account: {id: owner.id}, status: 'AUTHORIZED'},
		});
		expect(authorizedConnections).toHaveLength(1);
		expect(authorizedConnections[0]).toMatchObject({id: newestConnection.id, consentValidUntil});
		expect(getApp().get(BankingEncryptionService).decrypt(authorizedConnections[0].providerSessionId!)).toBe(
			'provider-session-revived',
		);
		expect(await accountRows.count({where: {bankConnection: {id: newestConnection.id}}})).toBe(1);
		for (const untouched of [olderConnection, addedConnection]) {
			expect(await connectionRows.findOneByOrFail({id: untouched.id})).toEqual(untouched);
		}
		expect(await untouchedBankAccounts()).toEqual(bankAccountsBefore);
	});

	it('joins a first connection finished meanwhile in another tab, waiting for that connection’s sync to let go', async () => {
		const owner = await createOwner();
		const firstTabState = await authorizeBank(owner.agent, provider);
		const secondTabState = await authorizeBank(owner.agent, provider);
		const tabSession = (sessionId: string) =>
			bankSession(
				sessionId,
				[{uid: `provider-account-${sessionId}`, identificationHash: 'hash-two-tabs', currency: 'EUR'}],
				new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
			);
		answerSession(provider, 'second-tab-code', tabSession('provider-session-second-tab'));
		answerSession(provider, 'first-tab-code', tabSession('provider-session-first-tab'));
		await returnFromBank({state: secondTabState, code: 'second-tab-code'}, 'connected');
		const connection = await connectionRows.findOneByOrFail({accountId: owner.id, status: 'AUTHORIZED'});
		await finishedSyncs(connection.id);
		await waitFor(
			() => syncLeaseHeld(connection.id),
			(held) => !held,
		);
		const release = await holdSyncLease(connection.id);
		const connectionBefore = await connectionRows.findOneByOrFail({id: connection.id});
		const leaseRequested = syncLeaseRequested(connection.id);
		const firstTab = returnFromBank({state: firstTabState, code: 'first-tab-code'}, 'connected').then(
			() => undefined,
		);

		try {
			await leaseRequested;
			expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(connectionBefore);
			expect(await connectionRows.countBy({accountId: owner.id, status: 'PENDING_AUTHORIZATION'})).toBe(1);
		} finally {
			await release();
			await firstTab;
		}

		const connections = await connectionRows.findBy({accountId: owner.id});
		expect(connections.map(({id, status}) => [id, status])).toEqual([[connection.id, 'AUTHORIZED']]);
		expect(getApp().get(BankingEncryptionService).decrypt(connections[0].providerSessionId!)).toBe(
			'provider-session-first-tab',
		);
	});

	it('completes an authorization of an owner with imported files, then the deletion of their account requested meanwhile', async () => {
		const dataSource = getApp().get(DataSource);
		const owner = await createOwner();
		await importFile(
			owner.agent,
			Buffer.from(
				camt053([
					{entries: [{amount: '3.00', indicator: 'DBIT', bookingDate: '2026-08-20', info: 'Example Shop'}]},
				]),
			),
		);
		await listenOnLoopback();
		const state = await authorizeBank(owner.agent, provider);
		answerSession(
			provider,
			'code',
			bankSession('provider-session-deleted-owner', [
				{uid: 'provider-account-deleted-owner', identificationHash: 'hash-deleted-owner', currency: 'EUR'},
			]),
		);
		let pendingLocked!: () => void;
		const holdsPending = new Promise<void>((resolve) => (pendingLocked = resolve));
		let releasePending!: () => void;
		const pendingReleased = new Promise<void>((resolve) => (releasePending = resolve));
		const holder = dataSource.transaction(async (manager) => {
			await manager.query(
				`SELECT "id" FROM "bank_connections" WHERE "accountId" = $1 AND "status" = 'PENDING_AUTHORIZATION' FOR UPDATE`,
				[owner.id],
			);
			pendingLocked();
			await pendingReleased;
		});
		await holdsPending;
		const authorized = returnFromBank({state, code: 'code'}, 'connected').then(() => undefined);
		let deletion: Promise<unknown> | undefined;
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 1,
			);
			deletion = owner.agent
				.delete('/accounts/me')
				.send({password: owner.credentials.password})
				.expect(204)
				.then(() => undefined);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 2,
			);
		} finally {
			releasePending();
		}
		await holder;
		await Promise.all([authorized, deletion]);

		expect(await dataSource.getRepository(Account).countBy({id: owner.id})).toBe(0);
		expect(await connectionRows.countBy({accountId: owner.id})).toBe(0);
	});
});
