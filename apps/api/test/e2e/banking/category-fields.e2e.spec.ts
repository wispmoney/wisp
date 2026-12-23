import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import type {QueryDeepPartialEntity} from 'typeorm';

import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
} from '@modules/banking/categorization/categorization-queue.constants';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {
	claimableCondition,
	counterpartyPaymentSql,
	isCounterpartyPayment,
	isModelCategorizable,
	modelCategorizableSql,
} from '@modules/banking/categorization/category-fields';

import {getApp} from '../../setup/e2e.setup';
import {HOURLY_SWEEP, runStartUpSweep} from '../../utils/ai-categorization';
import {bankingRepositories} from '../../utils/banking-repositories';
import {startedOutsideTests} from '../../utils/job-utils';
import {storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000);

const ROWS: Array<{
	name: string;
	values: QueryDeepPartialEntity<BankTransaction>;
	counterparty: boolean;
	categorizable: boolean;
	claimable: boolean;
}> = [
	{
		name: 'completed by the model',
		values: {category: 'SHOPPING', categoryStatus: 'COMPLETED', categorySource: 'AI'},
		counterparty: true,
		categorizable: true,
		claimable: false,
	},
	{
		name: 'filled from history',
		values: {category: 'SHOPPING', categoryStatus: 'COMPLETED', categorySource: 'HISTORY'},
		counterparty: true,
		categorizable: true,
		claimable: false,
	},
	{
		name: 'pending',
		values: {categoryStatus: 'PENDING'},
		counterparty: true,
		categorizable: true,
		claimable: true,
	},
	{
		name: 'failed',
		values: {categoryStatus: 'FAILED', categoryLastError: 'Transaction categorization failed.'},
		counterparty: true,
		categorizable: true,
		claimable: true,
	},
	{
		name: 'held by a worker that stopped',
		values: {categoryStatus: 'PROCESSING', categoryUpdatedAt: minutesAgo(16)},
		counterparty: true,
		categorizable: true,
		claimable: true,
	},
	{
		name: 'held by a working worker',
		values: {categoryStatus: 'PROCESSING', categoryUpdatedAt: minutesAgo(1)},
		counterparty: true,
		categorizable: true,
		claimable: false,
	},
	{
		name: 'set by the owner',
		values: {category: 'TRAVEL', categoryStatus: 'COMPLETED', categorySource: 'MANUAL'},
		counterparty: true,
		categorizable: false,
		claimable: false,
	},
	{
		name: 'pending, then set by the owner',
		values: {category: 'TRAVEL', categoryStatus: 'PENDING', categorySource: 'MANUAL'},
		counterparty: true,
		categorizable: false,
		claimable: true,
	},
	{
		name: 'an own transfer',
		values: {ownTransferEvidence: 'IBAN', category: 'TRANSFER_OUT', categoryStatus: 'COMPLETED'},
		counterparty: false,
		categorizable: false,
		claimable: false,
	},
	{
		name: 'an own transfer still pending',
		values: {ownTransferEvidence: 'NAME', categoryStatus: 'PENDING'},
		counterparty: false,
		categorizable: false,
		claimable: true,
	},
	{
		name: 'a currency exchange',
		values: {
			financialEventType: 'CURRENCY_EXCHANGE',
			financialEventSource: 'RULE',
			categoryStatus: 'NOT_APPLICABLE',
		},
		counterparty: false,
		categorizable: false,
		claimable: false,
	},
	{
		name: 'a currency exchange the owner categorized',
		values: {
			financialEventType: 'CURRENCY_EXCHANGE',
			financialEventSource: 'RULE',
			category: 'TRAVEL',
			categoryStatus: 'COMPLETED',
			categorySource: 'MANUAL',
		},
		counterparty: false,
		categorizable: false,
		claimable: false,
	},
];

describe('With AI categorization off for the app', () => {
	let queue: Queue;

	beforeAll(() => {
		queue = getApp().get(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
	});

	it('queues no waiting row at start or when asked to send it, and leaves it uncategorized or with the category it has', async () => {
		await queue.pause();
		try {
			const waiting = {amount: '-4.20', bookingDate: '2026-09-10', categoryStatus: 'PENDING'} as const;
			const {agent, bankData} = await createOwner({
				bankData: [
					{
						accounts: [
							{
								transactions: [
									waiting,
									{...waiting, category: 'GROCERIES', categorySource: 'AI'},
									waiting,
								],
							},
						],
					},
				],
			});
			const [atStart, categorized, asked] = bankData[0].bankAccounts[0].transactionIds;
			const reviewCounts = async () =>
				(await agent.get('/bank-transactions/review-counts').expect(200)).body as unknown;
			expect(await reviewCounts()).toMatchObject({categorizing: 2, uncategorized: 0});

			await runStartUpSweep();
			expect(await storedRow(atStart)).toMatchObject({category: null, categoryStatus: 'SKIPPED'});
			expect(await storedRow(categorized)).toMatchObject({category: 'GROCERIES', categoryStatus: 'SKIPPED'});
			await bankingRepositories().transactionRows.update(asked, {categoryStatus: 'PENDING'});
			await getApp().get(CategorizationScheduler).enqueueForTransactions([asked]);

			expect(await storedRow(asked)).toMatchObject({category: null, categoryStatus: 'SKIPPED'});
			expect(await reviewCounts()).toMatchObject({categorizing: 0, uncategorized: 2});
			expect(await queue.getJobs(['waiting', 'prioritized', 'delayed'])).toEqual([]);
		} finally {
			await queue.resume();
		}
	});

	it('removes the hourly sweep an earlier start installed', async () => {
		await queue.upsertJobScheduler(
			BANK_TRANSACTION_CATEGORIZATION_RECONCILE_SCHEDULER_ID,
			{every: 60 * 60 * 1000},
			{name: HOURLY_SWEEP.job},
		);

		await startedOutsideTests(() => getApp().get(CategorizationScheduler).onApplicationBootstrap());

		expect(await queue.getJobSchedulers()).toEqual([]);
	});
});

describe('Category eligibility', () => {
	it('decides the same rows in code and in SQL', async () => {
		const {bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: ROWS.map(({name}) => ({
								amount: '-4.20',
								bookingDate: '2026-09-10',
								description: `Example ${name}`,
							})),
						},
					],
				},
			],
		});
		const [{id: bankAccountId, transactionIds}] = bankData[0].bankAccounts;
		const {transactionRows} = bankingRepositories();
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": some of these states last only while a worker runs.
		for (const [index, {values}] of ROWS.entries()) await transactionRows.update(transactionIds[index], values);
		const stored = await transactionRows.findBy({bankAccountId});
		const byId = new Map(stored.map((row) => [row.id, row]));

		const selectIds = async (sql: string, parameters: Record<string, unknown> = {}) => {
			const rows = await transactionRows
				.createQueryBuilder('transaction')
				.select('transaction.id', 'id')
				.where('transaction."bankAccountId" = :bankAccountId', {bankAccountId})
				.andWhere(sql, parameters)
				.getRawMany<{id: string}>();
			return new Set(rows.map(({id}) => id));
		};
		const counterpartyIds = await selectIds(counterpartyPaymentSql('transaction'));
		const categorizableIds = await selectIds(modelCategorizableSql('transaction'));
		const claimable = claimableCondition('transaction');
		const claimableIds = await selectIds(claimable.sql, claimable.parameters);

		const decisions = ROWS.map(({name}, index) => {
			const row = byId.get(transactionIds[index])!;
			return {
				name,
				counterparty: isCounterpartyPayment(row),
				counterpartySql: counterpartyIds.has(row.id),
				categorizable: isModelCategorizable(row),
				categorizableSql: categorizableIds.has(row.id),
				claimable: claimableIds.has(row.id),
			};
		});
		expect(decisions).toEqual(
			ROWS.map(({name, counterparty, categorizable, claimable}) => ({
				name,
				counterparty,
				counterpartySql: counterparty,
				categorizable,
				categorizableSql: categorizable,
				claimable,
			})),
		);
	});
});
