import {jest} from '@jest/globals';

import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import type {EnableBankingTransactionsResult} from '@modules/banking/sync/enable-banking.types';

import {getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	connectBank,
	mockBankProvider,
	sampleBalances,
	sampleTransactions,
	synchronizeDue,
} from '../../utils/bank-provider';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {withSyncLeaseRenewals} from '../../utils/sync-lease';
import {holdRow, waitFor, waitForLocks} from '../../utils/wait-utils';

const OTHER_OWNER = 'another-sync';
const LOST_LEASE = {status: 503, code: 'wisp_busy'};

describe('The lease of a running bank sync', () => {
	let provider: BankProvider;
	let connectionRows: BankingRepositories['connectionRows'];
	let transactionRows: BankingRepositories['transactionRows'];
	let syncRuns: BankingRepositories['syncRuns'];
	let balanceRows: BankingRepositories['balanceRows'];

	beforeAll(() => {
		({connectionRows, transactionRows, syncRuns, balanceRows} = bankingRepositories());
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
		provider.getAccountBalances.mockResolvedValue(sampleBalances());
	});

	function holdTransactions(answer: () => Promise<EnableBankingTransactionsResult>) {
		let reach!: (signal: AbortSignal) => void;
		const reached = new Promise<AbortSignal>((resolve) => (reach = resolve));
		let release!: () => void;
		const released = new Promise<void>((resolve) => (release = resolve));
		provider.getAccountTransactions.mockImplementationOnce(async (_accountId, _options, signal) => {
			reach(signal!);
			await released;
			return answer();
		});
		return {reached, release};
	}

	const aborted = (signal: AbortSignal) =>
		waitFor(
			async () => signal.aborted,
			(isAborted) => isAborted,
		);

	async function expectNothingStored(connectionId: string, bankAccountId: string) {
		expect(await transactionRows.countBy({bankAccountId})).toBe(0);
		expect(await balanceRows.countBy({bankAccountId})).toBe(0);
		expect(await syncRuns.findBy({bankConnection: {id: connectionId}})).toEqual([
			expect.objectContaining({status: 'FAILED', finishedAt: expect.any(Date)}),
		]);
		const connection = await connectionRows.findOneByOrFail({id: connectionId});
		expect(connection).toMatchObject({status: 'AUTHORIZED', syncStatus: 'FAILED', syncStartedAt: null});
		expect(connection.nextSyncAt!.getTime()).toBeGreaterThan(Date.now());
	}

	it('is renewed while a long sync fetches, so a second sync cannot overlap it', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const fetching = holdTransactions(async () => fetchedTransactions(sampleTransactions('long')));

		await withSyncLeaseRenewals(connection.id, async (lease) => {
			const sync = synchronizeDue(connection.id);
			try {
				await fetching.reached;
				await lease.expireIn(60);
				lease.renew();
				await waitFor(lease.remainingSeconds, (seconds) => seconds > 60);
				await expect(
					getApp().get(BankingSyncService).synchronizeAutomatically(connection.id),
				).rejects.toMatchObject({status: 409, code: 'sync_running'});
			} finally {
				fetching.release();
			}
			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
			expect(await lease.owner()).toBeNull();
		});

		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
	});

	it('cancels a sync that loses it during the fetch, storing nothing and leaving the new owner its lease', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const fetching = holdTransactions(async () => fetchedTransactions(sampleTransactions('lost')));

		await withSyncLeaseRenewals(connection.id, async (lease) => {
			const sync = synchronizeDue(connection.id).catch((error: unknown) => error);
			try {
				const signal = await fetching.reached;
				await lease.giveTo(OTHER_OWNER);
				lease.renew();
				await aborted(signal);
			} finally {
				fetching.release();
			}
			expect(await sync).toMatchObject(LOST_LEASE);
			expect(await lease.owner()).toBe(OTHER_OWNER);
		});

		await expectNothingStored(connection.id, bankAccount.id);
	});

	it('stores nothing when a sync loses it while the run writes', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const dataSource = connectionRows.manager.connection;
		let releaseConnection = async () => {};
		const fetching = holdTransactions(async () => {
			releaseConnection = await holdRow(dataSource, 'bank_connections', connection.id);
			return fetchedTransactions(sampleTransactions('unwritten'));
		});

		await withSyncLeaseRenewals(connection.id, async (lease) => {
			const sync = synchronizeDue(connection.id).catch((error: unknown) => error);
			try {
				const signal = await fetching.reached;
				fetching.release();
				await waitForLocks(dataSource, 1);
				await lease.giveTo(OTHER_OWNER);
				lease.renew();
				await aborted(signal);
			} finally {
				await releaseConnection();
			}
			expect(await sync).toMatchObject(LOST_LEASE);
			expect(await lease.owner()).toBe(OTHER_OWNER);
		});

		await expectNothingStored(connection.id, bankAccount.id);
	});

	it('reports a run that was saved before the lease was lost', async () => {
		const {connection, bankAccount} = await connectBank(provider);
		const fetching = holdTransactions(async () => fetchedTransactions(sampleTransactions('saved')));
		fetching.release();
		const readRun = syncRuns.findOneBy.bind(syncRuns);

		await withSyncLeaseRenewals(connection.id, async (lease) => {
			jest.spyOn(syncRuns, 'findOneBy').mockImplementationOnce(async (run) => {
				await lease.giveTo(OTHER_OWNER);
				lease.renew();
				await aborted(await fetching.reached);
				return readRun(run);
			});

			expect(await synchronizeDue(connection.id)).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 5});
			expect(await lease.owner()).toBe(OTHER_OWNER);
		});

		expect(await transactionRows.countBy({bankAccountId: bankAccount.id})).toBe(5);
		expect(await connectionRows.findOneByOrFail({id: connection.id})).toMatchObject({syncStatus: 'SUCCEEDED'});
	});
});
