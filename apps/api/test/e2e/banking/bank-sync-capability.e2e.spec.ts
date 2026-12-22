import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {CONSENT_ENDING_SOON_MS, SYNC_BROKEN_AFTER_MS, type TestBankDataRequest} from '@wisp/contracts';
import Redis from 'ioredis';
import {Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {BankConnectionAlertService} from '@modules/banking/alerts/bank-connection-alert.service';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';
import {CONSENT_REVOCATION_TIMEOUT_MS} from '@modules/banking/connections/banking-consent-revocation.service';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {getApp, startNewAccountsFileFirstE2e} from '../../setup/e2e.setup';
import {
	BankProvider,
	PROVIDER_BANK,
	authorizeBank,
	bankSession,
	mockBankProvider,
	openBankSession,
	returnFromBank,
} from '../../utils/bank-provider';
import {pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {waitFor} from '../../utils/wait-utils';

startNewAccountsFileFirstE2e();

const CONNECT = {aspspName: PROVIDER_BANK.name, aspspCountry: PROVIDER_BANK.country};
const ROW = {amount: '-1.00', bookingDate: '2026-08-20'};
const BANK_SYNC_REFUSAL = refusal(403, 'bank_sync_not_enabled');

describe('Bank sync capability', () => {
	let app: INestApplication;
	let connections: Repository<BankConnection>;
	let capability: BankSyncCapabilityService;
	let provider: BankProvider;

	beforeAll(() => {
		app = getApp();
		connections = app.get(getRepositoryToken(BankConnection));
		capability = app.get(BankSyncCapabilityService);
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	async function createSubscriber(bankData: TestBankDataRequest[] = []) {
		const owner = await createOwner({bankData});
		await capability.setBankSync(owner.id, true);
		return owner;
	}

	it('gives a new account file import only: connecting, the bank list and refresh are refused, reads and removal stay open', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [{status: 'EXPIRED', accounts: [{transactions: [ROW]}]}],
		});
		const [{connectionId}] = bankData;
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(false);

		expect((await agent.post('/bank-connections/authorize').send(CONNECT).expect(403)).body).toEqual(
			BANK_SYNC_REFUSAL,
		);
		expect((await agent.get('/bank-connections/aspsps').expect(403)).body).toEqual(BANK_SYNC_REFUSAL);
		expect((await agent.post(`/bank-connections/${connectionId}/refresh`).expect(403)).body).toEqual(
			BANK_SYNC_REFUSAL,
		);
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(provider.startAuthorization).not.toHaveBeenCalled();
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();

		const listed = (await agent.get('/bank-connections').expect(200)).body as Array<{id: string}>;
		expect(listed.map((listedConnection) => listedConnection.id)).toEqual([connectionId]);
		const transactions = await agent.get(`/bank-connections/${connectionId}/transactions`).expect(200);
		expect(transactions.body.transactions).toHaveLength(1);
		await agent.get('/bank-transactions').expect(200);

		await agent.delete(`/bank-connections/${connectionId}`).send({confirmation: 'DELETE'}).expect(204);
		expect((await agent.get('/bank-connections').expect(200)).body).toEqual([]);
		expect((await agent.get('/bank-transactions').expect(200)).body.transactions).toEqual([]);
	});

	it('turning bank sync off closes the bank consents and keeps every row; turning it on lets the owner connect again', async () => {
		const {id, agent, bankData} = await createSubscriber([{accounts: [{transactions: [ROW]}]}]);
		const [{connectionId, bankAccounts}] = bankData;
		await openBankSession(provider, connectionId, {sessionId: 'session-to-close', due: false});
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(true);
		await agent.get('/bank-connections/aspsps').expect(200);
		const stateKeys = [
			`banking:authorization:${await authorizeBank(agent, provider)}`,
			`banking:authorization:${await authorizeBank(agent, provider)}`,
			`banking:authorization-index:account:${id}`,
		];
		expect(await app.get<Redis>(REDIS).exists(...stateKeys)).toBe(3);

		await capability.setBankSync(id, false);

		expect(await app.get<Redis>(REDIS).exists(...stateKeys)).toBe(0);

		expect(provider.deleteSession.mock.calls.map(([sessionId]) => sessionId)).toEqual(['session-to-close']);
		expect(await pendingProviderDeletes(app, 'session-to-close')).toEqual([]);
		expect(await connections.findOneByOrFail({id: connectionId})).toMatchObject({
			status: 'EXPIRED',
			providerSessionId: null,
			nextSyncAt: null,
		});
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(false);
		await agent.get('/bank-connections/aspsps').expect(403, BANK_SYNC_REFUSAL);
		expect((await agent.get('/bank-connections').expect(200)).body).toEqual([
			expect.objectContaining({
				id: connectionId,
				lastSuccessfulSyncAt: expect.any(String),
				bankAccounts: [expect.objectContaining({id: bankAccounts[0].id})],
			}),
		]);
		const rows = await agent.get('/bank-transactions').expect(200);
		expect(rows.body.transactions.map((row: {id: string}) => row.id)).toEqual(bankAccounts[0].transactionIds);

		const later = new Date(Date.now() + SYNC_BROKEN_AFTER_MS * 2);
		await app.get(BankConnectionAlertService).scan(later);
		expect(await connections.findOneByOrFail({id: connectionId})).toMatchObject({syncAlertFor: null});

		await capability.setBankSync(id, true);
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(true);
		provider.startAuthorization.mockClear();
		await agent.post('/bank-connections/authorize').send(CONNECT).expect(201);
		expect(provider.startAuthorization).toHaveBeenCalledTimes(1);
	});

	it('turning bank sync off while the provider refuses the close clears the session and keeps the close until the provider reports it gone', async () => {
		const {id, bankData} = await createSubscriber([{accounts: [{}]}]);
		const [{connectionId}] = bankData;
		await openBankSession(provider, connectionId, {sessionId: 'session-refused-at-switch-off', due: false});
		provider.deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'session-refused-at-switch-off') throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});
		try {
			await capability.setBankSync(id, false);
		} finally {
			provider.deleteSession.mockResolvedValue(undefined);
		}

		expect(await connections.findOneByOrFail({id: connectionId})).toMatchObject({
			status: 'EXPIRED',
			providerSessionId: null,
		});
		expect(await pendingProviderDeletes(app, 'session-refused-at-switch-off')).toEqual([
			expect.objectContaining({provider: 'enable-banking', kind: 'session', tries: 0, givenUpAt: null}),
		]);

		provider.deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'session-refused-at-switch-off')
				throw new EnableBankingClientError('provider_request_failed', 404);
		});
		try {
			await sweepPendingProviderDeletes(app, CONSENT_REVOCATION_TIMEOUT_MS - 1_000);
			expect(
				provider.deleteSession.mock.calls.filter(
					([sessionId]) => sessionId === 'session-refused-at-switch-off',
				),
			).toHaveLength(1);
			await sweepPendingProviderDeletes(app);
		} finally {
			provider.deleteSession.mockResolvedValue(undefined);
		}

		expect(
			provider.deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'session-refused-at-switch-off'),
		).toHaveLength(2);
		expect(await pendingProviderDeletes(app, 'session-refused-at-switch-off')).toEqual([]);
	});

	it('a connection removed while bank sync is switched off keeps one pending close for its refused session', async () => {
		const {id, agent, bankData} = await createSubscriber([{accounts: [{}]}]);
		const [{connectionId}] = bankData;
		await openBankSession(provider, connectionId, {sessionId: 'session-removed-while-switching-off', due: false});
		let switchedOff = false;
		provider.deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId !== 'session-removed-while-switching-off') return;
			if (!switchedOff) {
				switchedOff = true;
				await capability.setBankSync(id, false);
			}
			throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});

		try {
			await agent.delete(`/bank-connections/${connectionId}`).send({confirmation: 'DELETE'}).expect(204);
		} finally {
			provider.deleteSession.mockResolvedValue(undefined);
		}

		expect(await connections.countBy({id: connectionId})).toBe(0);
		expect(await pendingProviderDeletes(app, 'session-removed-while-switching-off')).toHaveLength(1);
	});

	it('a bank returning to an account whose bank sync was switched off connects nothing', async () => {
		const {id, agent} = await createSubscriber();
		const state = await authorizeBank(agent, provider);
		jest.spyOn(app.get<Redis>(REDIS), 'smembers').mockRejectedValueOnce(new Error('Redis is down'));
		await capability.setBankSync(id, false);

		await returnFromBank({state, code: 'authorization-code'}, 'error');

		expect(provider.createSession).not.toHaveBeenCalled();
		expect(await connections.countBy({accountId: id, status: 'AUTHORIZED'})).toBe(0);
	});

	it('bank sync switched off while the bank answers connects nothing and closes the consent the bank just gave', async () => {
		const {id, agent} = await createSubscriber();
		const state = await authorizeBank(agent, provider);
		provider.createSession.mockImplementationOnce(async () => {
			await capability.setBankSync(id, false);
			return bankSession('session-given-too-late', [
				{uid: 'late-account', identificationHash: 'late-hash', currency: 'EUR'},
			]);
		});

		await returnFromBank({state, code: 'authorization-code'}, 'error');

		expect(await connections.countBy({accountId: id, status: 'AUTHORIZED'})).toBe(0);
		expect(provider.deleteSession.mock.calls.map(([sessionId]) => sessionId)).toEqual(['session-given-too-late']);
		expect(await pendingProviderDeletes(app, 'session-given-too-late')).toEqual([]);
	});

	it('scheduled sync, bank alerts and consent emails skip accounts without bank sync', async () => {
		const consentValidUntil = new Date(Date.now() + CONSENT_ENDING_SOON_MS / 2);
		const bankData = [
			{syncStatus: 'SUCCEEDED' as const, consentValidUntil: consentValidUntil.toISOString(), accounts: [{}]},
		];
		const withSync = (await createSubscriber(bankData)).bankData[0].connectionId;
		const fileOnlyOwner = await createOwner({bankData});
		const fileOnly = fileOnlyOwner.bankData[0].connectionId;
		await openBankSession(provider, withSync, {sessionId: 'session-with-sync'});
		await openBankSession(provider, fileOnly);
		const connection = (id: string) => connections.findOneByOrFail({id});

		await runJob({queue: BANK_CONNECTION_SYNC_QUEUE, job: DISPATCH_BANK_CONNECTION_SYNCS_JOB});
		const synced = await waitFor(
			() => connection(withSync),
			({nextSyncAt}) => nextSyncAt! > new Date(),
		);

		expect(synced.syncStatus).toBe('SUCCEEDED');
		const {syncStatus, nextSyncAt} = await connection(fileOnly);
		expect({syncStatus, due: nextSyncAt! < new Date()}).toEqual({syncStatus: 'SUCCEEDED', due: true});
		expect(await app.get(BankingSyncService).synchronizeAutomatically(fileOnly)).toBeNull();
		expect(provider.getSessionAccounts.mock.calls.map(([sessionId]) => sessionId)).toEqual(['session-with-sync']);

		const alerts = app.get(BankConnectionAlertService);
		await alerts.scan();
		expect(await connection(withSync)).toMatchObject({
			consentExpiringAlertFor: consentValidUntil,
		});
		expect(await connection(fileOnly)).toMatchObject({
			consentExpiringAlertFor: null,
		});
		expect(await alerts.isStillDue(fileOnlyOwner.id, fileOnly, 'CONSENT_EXPIRING', consentValidUntil)).toBe(false);
	});
});
