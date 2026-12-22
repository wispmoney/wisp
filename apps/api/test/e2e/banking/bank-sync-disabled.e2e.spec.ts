import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {ConfigService} from '@nestjs/config';
import {Queue} from 'bullmq';
import Redis from 'ioredis';

import {REDIS} from '@core/redis/redis.constants';
import {
	BANK_TRANSACTION_AMOUNT_CONVERSION_JOB,
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';
import {BankingAuthorizationStateService} from '@modules/banking/connections/banking-authorization-state.service';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	BANK_CONNECTION_SYNC_SCHEDULER_ID,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
	SYNC_BANK_CONNECTION_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {BankingSyncQueueService} from '@modules/banking/sync/banking-sync-queue.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';

import {getApp, turnBankingIntegrationOffE2e} from '../../setup/e2e.setup';
import {
	BankProvider,
	PROVIDER_BANK,
	connectBank,
	mockBankProvider,
	returnFromBank,
	synchronizeDue,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {runJob} from '../../utils/job-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

turnBankingIntegrationOffE2e();

const UNAVAILABLE = refusal(503, 'bank_sync_unavailable');

describe('With bank sync turned off for the whole app', () => {
	let provider: BankProvider;
	let connectionRows: BankingRepositories['connectionRows'];
	let syncRuns: BankingRepositories['syncRuns'];

	beforeAll(() => {
		({connectionRows, syncRuns} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	async function createSubscriber() {
		const owner = await createOwner();
		await getApp().get(BankSyncCapabilityService).setBankSync(owner.id, true);
		return owner;
	}

	it('refuses to connect a bank and leaves a returning authorization untouched', async () => {
		const {id: accountId, agent} = await createSubscriber();
		await agent
			.post('/bank-connections/authorize')
			.send({aspspName: PROVIDER_BANK.name, aspspCountry: PROVIDER_BANK.country})
			.expect(503, UNAVAILABLE);
		expect(await connectionRows.countBy({accountId})).toBe(0);
		expect(provider.getAspsps).not.toHaveBeenCalled();
		expect(provider.startAuthorization).not.toHaveBeenCalled();

		const {connectionId} = await storeBankData(agent, {status: 'PENDING_AUTHORIZATION', accounts: [{}]});
		const pending = await connectionRows.findOneByOrFail({id: connectionId});
		const state = await getApp().get(BankingAuthorizationStateService).create({
			accountId,
			connectionId,
			aspspName: pending.aspspName,
			aspspCountry: pending.aspspCountry,
			replacesConnectionId: null,
		});

		await returnFromBank({state, code: 'code'}, 'error');

		expect(await getApp().get<Redis>(REDIS).exists(`banking:authorization:${state}`)).toBe(1);
		expect(await connectionRows.findOneByOrFail({id: connectionId})).toEqual(pending);
		expect(provider.createSession).not.toHaveBeenCalled();
	});

	it('syncs no bank: not on request, on schedule or after connecting', async () => {
		const {agent, connection} = await connectBank(provider, {owner: await createSubscriber()});
		const queue = getApp().get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));

		await agent.post(`/bank-connections/${connection.id}/refresh`).expect(503, UNAVAILABLE);
		expect(await synchronizeDue(connection.id)).toBeNull();
		const due = await connectionRows.findOneByOrFail({id: connection.id});
		expect(await getApp().get(BankingSyncService).synchronizeAutomatically(connection.id)).toBeNull();
		await getApp().get(BankingSyncQueueService).enqueueInitialSync(connection.id);
		expect(await queue.getJob(`bank-connection-sync-${connection.id}`)).toBeUndefined();
		await runJob({queue: BANK_CONNECTION_SYNC_QUEUE, job: DISPATCH_BANK_CONNECTION_SYNCS_JOB});
		await runJob({
			queue: BANK_CONNECTION_SYNC_QUEUE,
			job: SYNC_BANK_CONNECTION_JOB,
			data: {connectionId: connection.id},
		});

		expect(await queue.getJob(`bank-connection-sync-${connection.id}`)).toBeUndefined();
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(due);
		expect(await syncRuns.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(provider.getSessionAccounts).not.toHaveBeenCalled();
	});

	it('removes the schedule an earlier start installed', async () => {
		const queue = getApp().get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
		await queue.upsertJobScheduler(
			BANK_CONNECTION_SYNC_SCHEDULER_ID,
			{every: 600_000},
			{name: DISPATCH_BANK_CONNECTION_SYNCS_JOB},
		);
		const config = getApp().get(ConfigService);
		config.set('NODE_ENV', 'development');
		try {
			await getApp().get(BankingSyncQueueService).onModuleInit();
		} finally {
			config.set('NODE_ENV', 'test');
		}

		expect(await queue.getJobSchedulers()).toEqual([]);
	});

	it('converts the amounts of imported files', async () => {
		const {agent} = await createOwner();
		const {bankAccounts} = await storeBankData(agent, {
			statementFiles: true,
			accounts: [{currency: 'EUR', transactions: [{amount: '-10.00', bookingDate: '2026-09-04'}]}],
		});
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		const {transactionRows} = bankingRepositories();
		const [id] = bankAccounts[0].transactionIds;
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route converts what it stores, so the amount a pass still owes is cleared here.
		await transactionRows.update(id, {amountInBaseCurrency: null, baseAmountMethod: null});

		await runJob({
			queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
			job: BANK_TRANSACTION_AMOUNT_CONVERSION_JOB,
		});

		expect(await transactionRows.findOneByOrFail({id})).toMatchObject({
			amountInBaseCurrency: '-10.00',
			baseAmountMethod: 'SAME',
		});
	});
});
