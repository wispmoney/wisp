import {getQueueToken} from '@nestjs/bullmq';
import type {TestBankTransactionInput} from '@wisp/contracts';
import {Queue} from 'bullmq';

import {addDays} from '@modules/banking/banking.utils';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';

import {
	enableAiCategorizationE2e,
	enableAiCategorizationWebSearchE2e,
	getApp,
	limitAiFreePoolE2e,
	startNewAccountsFileFirstE2e,
} from '../../setup/e2e.setup';
import {withoutSending} from '../../utils/ai-categorization';
import {named} from '../../utils/bank-rows';
import {mockModelAnswers} from '../../utils/categorization-model';
import {waitForIdleQueue} from '../../utils/job-utils';
import {type TestOwner, createOwner, storeBankData} from '../../utils/owner';

const NEWEST_ROWS = 60;

enableAiCategorizationE2e();
enableAiCategorizationWebSearchE2e();
startNewAccountsFileFirstE2e();
limitAiFreePoolE2e({usd: 80, historyStopUsd: 72, newestRows: NEWEST_ROWS});

describe('Batches of payments waiting for the categorization model', () => {
	jest.setTimeout(60_000);

	const model = mockModelAnswers();

	beforeEach(() => model.answerWith());

	afterAll(() => jest.restoreAllMocks());

	const queue = () => getApp().get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));

	const shops = (count: number, label: string) =>
		Array.from({length: count}, (_, index) => `Example ${label} ${index}`);
	const visits = (count: number, shop: string) => Array.from({length: count}, () => shop);

	async function storeNewestFirst(
		{agent}: TestOwner,
		payees: readonly string[],
		overrides: Record<number, Partial<TestBankTransactionInput>> = {},
	): Promise<string[]> {
		const {bankAccounts} = await withoutSending(() =>
			storeBankData(agent, {
				accounts: [
					{
						transactions: payees.map((payee, index) => ({
							...named(payee),
							bookingDate: addDays('2026-09-05', -index),
							amount: '-15.00',
							...overrides[index],
						})),
					},
				],
			}),
		);
		return bankAccounts[0].transactionIds;
	}

	async function send(ids: readonly string[], times = 1): Promise<number> {
		await queue().pause();
		let jobs: number;
		try {
			for (let time = 0; time < times; time++)
				await getApp().get(CategorizationScheduler).enqueueForTransactions(ids);
			jobs = (await queue().getJobCounts('prioritized')).prioritized;
		} finally {
			await queue().resume();
		}
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		return jobs;
	}

	const calls = () =>
		model.categorize.mock.calls.map(([inputs, , {accountId, searchQuery}]) => ({
			accountId,
			shop: searchQuery,
			rows: inputs.map(({correlationId}) => correlationId),
		}));
	const callsFor = (shop: string) =>
		calls()
			.filter((call) => call.shop === shop)
			.map(({rows}) => rows);

	it("asks once about a shop's payments and refunds among the newest rows, then once about its older ones, recent shops first", async () => {
		const payees = shops(NEWEST_ROWS + 60, 'Shop');
		for (const index of [2, 30, 59, 61, 118]) payees[index] = 'Example Bakery';
		const ids = await storeNewestFirst(await createOwner(), payees, {30: {amount: '15.00'}});

		await send(ids);

		expect(callsFor('Example Bakery')).toEqual([
			[ids[2], ids[30], ids[59]],
			[ids[61], ids[118]],
		]);
		const newest = new Set(ids.slice(0, NEWEST_ROWS));
		const sentShops = (tier: (id: string) => boolean) => [
			...new Set(
				calls()
					.filter(({rows}) => rows.every(tier))
					.map(({shop}) => shop),
			),
		];
		const tierOfCall = calls().map(({rows}) => rows.every((id) => newest.has(id)));
		expect(tierOfCall).toEqual(tierOfCall.toSorted((first, second) => Number(second) - Number(first)));
		expect(sentShops((id) => newest.has(id))).toEqual([...new Set(payees.slice(0, NEWEST_ROWS))]);
		expect(sentShops((id) => !newest.has(id))).toEqual([...new Set(payees.slice(NEWEST_ROWS))]);
	});

	it('splits only a shop with more payments than a batch holds, fills the batches left partly empty, and queues the same payments once', async () => {
		const ids = await storeNewestFirst(await createOwner(), [
			...shops(NEWEST_ROWS, 'Shop'),
			...shops(20, 'Cafe'),
			...visits(40, 'Example Bakery'),
			...shops(20, 'Florist'),
			...visits(70, 'Example Market'),
		]);
		const bakery = ids.slice(80, 120);
		const market = ids.slice(140);

		const jobs = await send(ids, 2);

		expect(jobs).toBe(6);
		expect(callsFor('Example Bakery')).toEqual([bakery]);
		const marketCalls = callsFor('Example Market').toSorted((first, second) => second.length - first.length);
		expect(marketCalls).toEqual([market.slice(0, 50), market.slice(50)]);
		expect(
			calls()
				.flatMap(({rows}) => rows)
				.toSorted(),
		).toEqual(ids.toSorted());
	});

	it("asks about each owner's shops apart, one owner after the other", async () => {
		const twoBatches = [...visits(28, 'Example Bakery'), ...visits(28, 'Example Market'), ...shops(4, 'Cafe')];
		const owners = [
			{owner: await createOwner(), payees: twoBatches},
			{owner: await createOwner(), payees: twoBatches},
			{owner: await createOwner(), payees: ['Example Bakery']},
		];
		const stored: string[][] = [];
		for (const {owner, payees} of owners) stored.push(await storeNewestFirst(owner, payees));

		const jobs = await send(stored.flat());

		expect(jobs).toBe(4);
		for (const [index, {owner, payees}] of owners.entries()) {
			const own = calls().filter(({accountId}) => accountId === owner.id);
			expect(own.flatMap(({rows}) => rows).toSorted()).toEqual(stored[index].toSorted());
			expect(own.map(({shop}) => shop).toSorted()).toEqual([...new Set(payees)].toSorted());
		}
		const order = calls().map(({accountId}) => accountId);
		expect(order).toEqual(order.toSorted());
	});
});
