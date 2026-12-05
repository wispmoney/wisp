import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {CONSENT_ENDING_SOON_MS, SYNC_BROKEN_AFTER_MS} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {Repository} from 'typeorm';

import {BANK_CONNECTION_SYNC_QUEUE} from '@core/queue/queue.constants';
import {Account} from '@modules/account/account.entity';
import {BankConnectionAlertService} from '@modules/banking/alerts/bank-connection-alert.service';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankSyncCapabilityService} from '@modules/banking/services/bank-sync-capability.service';
import {CONSENT_REVOCATION_TIMEOUT_MS} from '@modules/banking/services/banking-consent-revocation.service';
import {BankingEncryptionService} from '@modules/banking/services/banking-encryption.service';
import {BankingSyncQueueService} from '@modules/banking/services/banking-sync-queue.service';
import {BankingSyncService} from '@modules/banking/services/banking-sync.service';
import {EnableBankingClient, EnableBankingClientError} from '@modules/banking/services/enable-banking.client';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp, startNewAccountsFileFirstE2e} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

startNewAccountsFileFirstE2e();

const BANK_SYNC_REFUSAL = {
	statusCode: 403,
	error: 'Forbidden',
	code: 'bank_sync_not_enabled',
	message: expect.any(String),
};

describe('Bank sync capability', () => {
	let app: INestApplication;
	let httpServer: Server;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let capability: BankSyncCapabilityService;
	let encryption: BankingEncryptionService;
	let getAspsps: jest.SpiedFunction<EnableBankingClient['getAspsps']>;
	let startAuthorization: jest.SpiedFunction<EnableBankingClient['startAuthorization']>;
	let createSession: jest.SpiedFunction<EnableBankingClient['createSession']>;
	let deleteSession: jest.SpiedFunction<EnableBankingClient['deleteSession']>;
	let getSessionAccounts: jest.SpiedFunction<EnableBankingClient['getSessionAccounts']>;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		capability = app.get(BankSyncCapabilityService);
		encryption = app.get(BankingEncryptionService);
		const client = app.get(EnableBankingClient);
		getAspsps = jest
			.spyOn(client, 'getAspsps')
			.mockResolvedValue([{name: 'Example Bank', country: 'NL', maximumConsentValiditySeconds: 90 * 86_400}]);
		startAuthorization = jest
			.spyOn(client, 'startAuthorization')
			.mockResolvedValue({url: 'https://auth.example.test/authorize', authorizationId: randomUUID()});
		createSession = jest.spyOn(client, 'createSession');
		deleteSession = jest.spyOn(client, 'deleteSession').mockResolvedValue(undefined);
		getSessionAccounts = jest.spyOn(client, 'getSessionAccounts');
	});

	beforeEach(() => {
		getAspsps.mockClear();
		startAuthorization.mockClear();
		createSession.mockClear();
		deleteSession.mockClear();
		getSessionAccounts.mockClear();
	});

	it('gives a new account file import only: connecting, the bank list and refresh are refused, reads and removal stay open', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(false);
		const {connection, bankAccount} = await leftoverBankAccount(id);

		expect(
			(
				await agent
					.post('/bank-connections/authorize')
					.send({aspspName: 'Example Bank', aspspCountry: 'NL'})
					.expect(403)
			).body,
		).toEqual(BANK_SYNC_REFUSAL);
		expect((await agent.get('/bank-connections/aspsps').expect(403)).body).toEqual(BANK_SYNC_REFUSAL);
		expect((await agent.post(`/bank-connections/${connection.id}/refresh`).expect(403)).body).toEqual(
			BANK_SYNC_REFUSAL,
		);
		expect(getAspsps).not.toHaveBeenCalled();
		expect(startAuthorization).not.toHaveBeenCalled();
		expect(getSessionAccounts).not.toHaveBeenCalled();

		const listed = (await agent.get('/bank-connections').expect(200)).body as Array<{id: string}>;
		expect(listed.map((listedConnection) => listedConnection.id)).toEqual([connection.id]);
		const transactions = await agent.get(`/bank-connections/${connection.id}/transactions`).expect(200);
		expect(transactions.body.transactions).toHaveLength(1);
		await agent.get('/bank-transactions').expect(200);

		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await fixtures.connections.countBy({id: connection.id})).toBe(0);
		expect(await fixtures.bankAccounts.countBy({id: bankAccount.id})).toBe(0);
	});

	it('turning bank sync off closes the bank consents and keeps every row; turning it on lets the owner connect again', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(id, true);
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(true);
		await agent.get('/bank-connections/aspsps').expect(200);
		const connection = await fixtures.createConnection(
			{id},
			{aspspName: 'Example Bank', providerSessionId: encryption.encrypt('session-to-close')},
		);
		const bankAccount = await fixtures.createBankAccount(connection);
		await fixtures.createTransaction(bankAccount);
		await fixtures.createSyncRun(connection);

		await capability.setBankSync(id, false);

		expect(deleteSession.mock.calls.map(([sessionId]) => sessionId)).toEqual(['session-to-close']);
		expect(await pendingProviderDeletes(app, 'session-to-close')).toEqual([]);
		expect(await fixtures.connections.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			providerSessionId: null,
			nextSyncAt: null,
		});
		expect(await fixtures.bankAccounts.countBy({bankConnection: {id: connection.id}})).toBe(1);
		expect(await fixtures.transactions.countBy({bankAccount: {id: bankAccount.id}})).toBe(1);
		expect(await fixtures.syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(1);
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(false);
		await agent.get('/bank-connections/aspsps').expect(403);
		const listed = (await agent.get('/bank-connections').expect(200)).body as Array<{id: string}>;
		expect(listed.map((listedConnection) => listedConnection.id)).toEqual([connection.id]);

		// A switched-off account hears nothing about its ended bank access, however long ago it last synced.
		const later = new Date(Date.now() + SYNC_BROKEN_AFTER_MS * 2);
		await app.get(BankConnectionAlertService).scan(later);
		expect(await fixtures.connections.findOneByOrFail({id: connection.id})).toMatchObject({syncAlertFor: null});

		await capability.setBankSync(id, true);
		expect((await agent.get('/accounts/me').expect(200)).body.bankSyncEnabled).toBe(true);
		await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Example Bank', aspspCountry: 'NL'})
			.expect(201);
		expect(startAuthorization).toHaveBeenCalledTimes(1);
	});

	it('turning bank sync off while the provider refuses the close clears the session and keeps the close until the provider reports it gone', async () => {
		const {id} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(id, true);
		const connection = await fixtures.createConnection(
			{id},
			{aspspName: 'Example Bank', providerSessionId: encryption.encrypt('session-refused-at-switch-off')},
		);
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'session-refused-at-switch-off') throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});
		try {
			await capability.setBankSync(id, false);
		} finally {
			deleteSession.mockResolvedValue(undefined);
		}

		expect(await fixtures.connections.findOneByOrFail({id: connection.id})).toMatchObject({
			status: 'EXPIRED',
			providerSessionId: null,
		});
		expect(await pendingProviderDeletes(app, 'session-refused-at-switch-off')).toEqual([
			expect.objectContaining({provider: 'enable-banking', kind: 'session', tries: 0, givenUpAt: null}),
		]);

		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId === 'session-refused-at-switch-off')
				throw new EnableBankingClientError('provider_request_failed', 404);
		});
		try {
			await sweepPendingProviderDeletes(app, CONSENT_REVOCATION_TIMEOUT_MS - 1_000);
			expect(
				deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'session-refused-at-switch-off'),
			).toHaveLength(1);
			await sweepPendingProviderDeletes(app);
		} finally {
			deleteSession.mockResolvedValue(undefined);
		}

		expect(
			deleteSession.mock.calls.filter(([sessionId]) => sessionId === 'session-refused-at-switch-off'),
		).toHaveLength(2);
		expect(await pendingProviderDeletes(app, 'session-refused-at-switch-off')).toEqual([]);
	});

	it('a connection removed while bank sync is switched off keeps one pending close for its refused session', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(id, true);
		const connection = await fixtures.createConnection(
			{id},
			{aspspName: 'Example Bank', providerSessionId: encryption.encrypt('session-removed-while-switching-off')},
		);
		let switchedOff = false;
		deleteSession.mockImplementation(async (sessionId) => {
			if (sessionId !== 'session-removed-while-switching-off') return;
			if (!switchedOff) {
				switchedOff = true;
				await capability.setBankSync(id, false);
			}
			throw new EnableBankingClientError('ASPSP_ERROR', 503);
		});

		try {
			await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
		} finally {
			deleteSession.mockResolvedValue(undefined);
		}

		expect(await fixtures.connections.countBy({id: connection.id})).toBe(0);
		expect(await pendingProviderDeletes(app, 'session-removed-while-switching-off')).toHaveLength(1);
	});

	it('a bank returning to an account whose bank sync was switched off connects nothing', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(id, true);
		await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Example Bank', aspspCountry: 'NL'})
			.expect(201);
		const state = startAuthorization.mock.calls.at(-1)?.[0].state;
		if (!state) throw new Error('Authorization state was not created.');
		// As an operator would set it, leaving the authorization in progress.
		await accounts.update({id}, {bankSyncEnabled: false});

		await request(httpServer)
			.get('/bank-connections/callback')
			.query({state, code: 'authorization-code'})
			.expect(302)
			.expect('Location', 'http://localhost:5173/accounts?result=error');

		expect(createSession).not.toHaveBeenCalled();
		expect(await fixtures.connections.countBy({accountId: id, status: 'AUTHORIZED'})).toBe(0);
	});

	it('bank sync switched off while the bank answers connects nothing and closes the consent the bank just gave', async () => {
		const {id, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(id, true);
		await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Example Bank', aspspCountry: 'NL'})
			.expect(201);
		const state = startAuthorization.mock.calls.at(-1)?.[0].state;
		if (!state) throw new Error('Authorization state was not created.');
		createSession.mockImplementationOnce(async () => {
			await accounts.update({id}, {bankSyncEnabled: false});
			return {
				sessionId: 'session-given-too-late',
				consentValidUntil: '2031-06-01T00:00:00.000Z',
				aspsp: {name: 'Example Bank', country: 'NL'},
				accounts: [{uid: 'late-account', identificationHash: 'late-hash', currency: 'EUR'}],
			};
		});

		await request(httpServer)
			.get('/bank-connections/callback')
			.query({state, code: 'authorization-code'})
			.expect(302)
			.expect('Location', 'http://localhost:5173/accounts?result=error');

		expect(await fixtures.connections.countBy({accountId: id, status: 'AUTHORIZED'})).toBe(0);
		expect(deleteSession.mock.calls.map(([sessionId]) => sessionId)).toEqual(['session-given-too-late']);
		expect(await pendingProviderDeletes(app, 'session-given-too-late')).toEqual([]);
	});

	it('scheduled sync, bank alerts and consent emails skip accounts without bank sync', async () => {
		const withSync = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await capability.setBankSync(withSync.id, true);
		const withoutSync = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const consentValidUntil = new Date(Date.now() + CONSENT_ENDING_SOON_MS / 2);
		const dueConnection = (accountId: string) =>
			fixtures.createConnection(
				{id: accountId},
				{
					providerSessionId: encryption.encrypt(`session-${accountId}`),
					consentValidUntil,
					nextSyncAt: new Date(Date.now() - 60_000),
					syncStatus: 'SUCCEEDED',
				},
			);
		const synced = await dueConnection(withSync.id);
		const fileOnly = await dueConnection(withoutSync.id);

		const queue = app.get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		const add = jest.spyOn(queue, 'add').mockResolvedValue(undefined as never);
		try {
			await app.get(BankingSyncQueueService).dispatchDueConnections();
			const queued = add.mock.calls.map(([, data]) => (data as {connectionId: string}).connectionId);
			expect(queued).toContain(synced.id);
			expect(queued).not.toContain(fileOnly.id);
		} finally {
			add.mockRestore();
		}

		// A job queued before bank sync was switched off finds nothing to do.
		expect(await app.get(BankingSyncService).synchronizeAutomatically(fileOnly.id)).toBeNull();
		expect(getSessionAccounts).not.toHaveBeenCalled();

		const alerts = app.get(BankConnectionAlertService);
		await alerts.scan();
		expect(await fixtures.connections.findOneByOrFail({id: synced.id})).toMatchObject({
			consentExpiringAlertFor: consentValidUntil,
		});
		expect(await fixtures.connections.findOneByOrFail({id: fileOnly.id})).toMatchObject({
			consentExpiringAlertFor: null,
		});
		expect(await alerts.isStillDue(withoutSync.id, fileOnly.id, 'CONSENT_EXPIRING', consentValidUntil)).toBe(false);
	});

	/** A bank account left from live sync on an account that no longer has it. */
	async function leftoverBankAccount(accountId: string) {
		const connection = await fixtures.createConnection(
			{id: accountId},
			{aspspName: 'Example Bank', status: 'EXPIRED', providerSessionId: null},
		);
		const bankAccount = await fixtures.createBankAccount(connection);
		await fixtures.createTransaction(bankAccount);
		return {connection: connection as BankConnection, bankAccount};
	}
});
