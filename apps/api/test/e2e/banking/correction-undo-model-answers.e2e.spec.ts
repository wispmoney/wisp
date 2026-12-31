import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import {DataSource} from 'typeorm';

import {CategorizationPipeline} from '@modules/banking/categorization/categorization-pipeline.service';
import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
} from '@modules/banking/categorization/categorization-queue.constants';

import {enableAiCategorizationE2e, getApp} from '../../setup/e2e.setup';
import {connectBank, mockBankProvider, synchronizeQueued} from '../../utils/bank-provider';
import {bankingRepositories} from '../../utils/banking-repositories';
import {
	type CategorizationModel,
	EXAMPLE_CAFE,
	answeredRow,
	chosenRow,
	followingRow,
	holdReportingCurrencyChange,
	mockCategorizationModel,
	unansweredRow,
	undoPath,
} from '../../utils/correction-undo-utils';
import {followUps} from '../../utils/follow-ups';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdSyncLease, syncLeaseRequested} from '../../utils/sync-lease';
import {waitFor, waitForLocks} from '../../utils/wait-utils';

enableAiCategorizationE2e();

function runOnSecondWorker(ids: string[]): Promise<void> {
	return getApp().get(CategorizationPipeline).processTransactionJob(ids);
}

describe('Undo a correction while the model or a sync works on its rows', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	beforeAll(listenOnLoopback);

	afterEach(() => model.finishCalls());

	afterAll(() => jest.restoreAllMocks());

	it('restores a row whose bank text a sync changed since, and lets the model check the new text', async () => {
		const provider = await mockBankProvider();
		const {agent, connection, bankAccount} = await connectBank(provider);
		const sync = (description: string) =>
			synchronizeQueued(provider, connection.id, [
				{
					providerTransactionId: 'example-payment',
					amount: '10.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					bookingDate: '2026-09-10',
					valueDate: '2026-09-10',
					description,
				},
			]);
		await sync('Example Cafe');
		const {id} = await bankingRepositories().transactionRows.findOneByOrFail({bankAccountId: bankAccount.id});
		const read = () => storedRow(id);
		await waitFor(read, (row) => row.category === 'GROCERIES' && row.categoryStatus === 'COMPLETED');
		const saved = await agent.patch(`/bank-transactions/${id}/category`).send({category: 'TRAVEL'}).expect(200);
		await sync('Example Bakery');
		expect(await read()).toMatchObject({
			description: 'Example Bakery',
			category: 'TRAVEL',
			categorySource: 'MANUAL',
		});
		const {calling, finish} = model.pauseCallFor(id, 'EATING_OUT');

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

		await calling;
		expect(await read()).toMatchObject({
			category: 'GROCERIES',
			categorySource: 'AI',
			categoryStatus: 'PROCESSING',
		});
		finish();
		await waitFor(read, (row) => row.category === 'EATING_OUT' && row.categoryStatus === 'COMPLETED');
	});

	it('returns a row the model was working on to waiting, and refuses the answer that was already on its way', async () => {
		const {agent, ids, read} = await model.seed({
			waiting: unansweredRow('2026-09-10', '-10.00'),
		});
		const late = model.pauseCallFor(ids.waiting, 'HEALTH');
		const otherWorker = runOnSecondWorker([ids.waiting]);
		await late.calling;
		const saved = await agent
			.patch(`/bank-transactions/${ids.waiting}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		const next = model.pauseCallFor(ids.waiting, 'GROCERIES');
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});
		await next.calling;

		late.finish();
		await otherWorker;

		expect(await read('waiting')).toMatchObject({
			category: null,
			categorySource: null,
			categoryStatus: 'PROCESSING',
		});
		next.finish();
		expect(
			await waitFor(
				() => read('waiting'),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({category: 'GROCERIES', categorySource: 'AI'});
	});

	it('categorizes a restored row again though the job that had it is still running', async () => {
		const {agent} = await createOwner();
		const queue = getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		await queue.pause();
		let ids: {waiting: string};
		let late: ReturnType<CategorizationModel['pauseCallFor']>;
		try {
			({ids} = await storeNamedRows(agent, {
				waiting: {amount: '-10.00', bookingDate: '2026-09-10', ...EXAMPLE_CAFE},
			}));
			late = model.pauseCallFor(ids.waiting, 'HEALTH');
		} finally {
			await queue.resume();
		}
		await late.calling;
		const saved = await agent
			.patch(`/bank-transactions/${ids.waiting}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});
		expect(await storedRow(ids.waiting)).toMatchObject({
			category: null,
			categorySource: null,
			categoryStatus: 'PENDING',
		});

		late.finish();

		expect(
			await waitFor(
				() => storedRow(ids.waiting),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({category: 'GROCERIES', categorySource: 'AI'});
	});

	it('restores a row a correction sent back to the model, whose late answer then changes nothing', async () => {
		const {agent, ids, read, stored} = await model.seed({
			corrected: chosenRow('2026-09-10', '-10.00', 'HEALTH'),
			follower: followingRow('2026-09-09', '-11.00', 'HEALTH'),
		});
		const before = await stored();
		const late = model.pauseCallFor(ids.follower, 'GROCERIES');
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'NEEDS_REVIEW', followUps: followUps(null, ids.follower)})
			.expect(200);
		await late.calling;
		expect((await read('follower')).categoryStatus).toBe('PROCESSING');

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
		late.finish();
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);

		expect(await stored()).toEqual(before);
	});

	it('waits with an undo for a running sync of the bank', async () => {
		const {agent, connectionId, ids, read} = await model.seed({market: answeredRow('2026-09-08', '-12.00')});
		const {body: saved} = await agent
			.patch(`/bank-transactions/${ids.market}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		const endSync = await holdSyncLease(connectionId);
		const leaseAsked = syncLeaseRequested(connectionId);
		const undone = agent
			.post(undoPath(saved.undoId))
			.expect(200, {restored: 1, skipped: 0})
			.then(() => undefined);
		try {
			await leaseAsked;
			expect((await read('market')).category).toBe('TRAVEL');
		} finally {
			await endSync();
		}

		await undone;
		expect((await read('market')).category).toBe('SHOPPING');
	});

	it.each([
		{second: 'single', path: (id: string) => `/bank-transactions/${id}/category`},
		{second: 'bulk', path: () => '/bank-transactions/bulk-category'},
	])(
		'gives a follow-up of overlapping saves the category of the first, and the second leaves it (single and $second)',
		async ({second, path}) => {
			const {
				id: ownerId,
				agent,
				ids,
				read,
			} = await model.seed({
				first: answeredRow('2026-09-10', '-10.00'),
				second: answeredRow('2026-09-09', '-11.00'),
				follower: followingRow('2026-09-08', '-12.00', 'HEALTH'),
			});
			const dataSource = getApp().get(DataSource);
			const endChange = await holdReportingCurrencyChange(ownerId);
			const saves = Promise.all([
				agent
					.patch(`/bank-transactions/${ids.first}/category`)
					.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower)})
					.expect(200),
				agent
					.patch(path(ids.second))
					.send(
						second === 'bulk'
							? {
									transactionIds: [ids.second],
									category: 'EATING_OUT',
									followUps: followUps('EATING_OUT', ids.follower),
								}
							: {category: 'EATING_OUT', followUps: followUps('EATING_OUT', ids.follower)},
					)
					.expect(200),
			]);
			try {
				await waitForLocks(dataSource, 2);
			} finally {
				await endChange();
			}
			const answers = (await saves).map(({body}, index) => ({
				category: index === 0 ? 'TRAVEL' : 'EATING_OUT',
				updated: body.updated as number,
				leftAsIs: body.leftAsIs as number | undefined,
			}));

			const [first, later] = answers.sort((a, b) => b.updated - a.updated);
			expect(first).toMatchObject({updated: 2, leftAsIs: undefined});
			expect(later).toMatchObject({updated: 1, leftAsIs: 1});
			expect(await read('follower')).toMatchObject({category: first.category, categorySource: 'HISTORY'});
		},
	);

	it("waits with every correction for a reporting-currency change, and refuses what is not the owner's at once", async () => {
		const {
			id: ownerId,
			agent,
			ids,
		} = await model.seed({
			shop: answeredRow('2026-09-10', '-10.00'),
			cafe: answeredRow('2026-09-09', '-11.00'),
			market: answeredRow('2026-09-08', '-12.00'),
		});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const other = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const {body: otherTag} = await other.agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const {merchantKey} = await storedRow(ids.shop);
		const dataSource = getApp().get(DataSource);
		const endChange = await holdReportingCurrencyChange(ownerId);
		const saves = Promise.all([
			agent
				.patch('/bank-transactions/bulk-tag')
				.send({transactionIds: [ids.shop], tagId: tag.id})
				.expect(200),
			agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({transactionIds: [ids.cafe], leftOutOfTotals: true})
				.expect(200),
			agent.patch(`/bank-transactions/${ids.market}/category`).send({category: 'TRAVEL'}).expect(200),
			runJob({
				queue: BANK_TRANSACTION_CATEGORIZATION_QUEUE,
				job: APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
				data: {accountId: ownerId, merchantKey, followUps: followUps('TRAVEL', ids.shop)},
			}),
		]);
		try {
			await waitForLocks(dataSource, 4);
			const foreign = [other.ids.shop];
			await agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({transactionIds: foreign, leftOutOfTotals: true})
				.expect(404, refusal(404, 'transaction_not_found'));
			await agent
				.patch('/bank-transactions/bulk-tag')
				.send({transactionIds: foreign, tagId: tag.id})
				.expect(404, refusal(404, 'transaction_not_found'));
			await agent
				.patch('/bank-transactions/bulk-tag')
				.send({transactionIds: [ids.shop], tagId: otherTag.id})
				.expect(404, refusal(404, 'tag_not_found'));
		} finally {
			await endChange();
		}
		await saves;
	});
});
