import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import {DataSource, DeepPartial} from 'typeorm';

import {
	APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
} from '@core/queue/queue.constants';
import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '@modules/banking/categorization/bank-transaction-categorization-input';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {CategorizationPipeline} from '@modules/banking/categorization/categorization-pipeline.service';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {lockOwnerCorrections} from '@modules/banking/corrections/correction-records';
import {CorrectionUndoService} from '@modules/banking/corrections/correction-undo.service';
import type {EnableBankingTransaction} from '@modules/banking/enable-banking.types';
import {recomputeOwnTransfersAndCategories} from '@modules/banking/own-transfer/own-transfer-category';
import {lockReportingCurrencyForChange} from '@modules/banking/reporting-currency';
import {AccountHistoryWriterService} from '@modules/banking/services/account-history-writer.service';
import {BankingConnectionLockService} from '@modules/banking/services/banking-connection-lock.service';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {enableAiCategorizationE2e, getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {lockWaits, waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();

const EXAMPLE_CAFE = {description: 'Example Cafe', counterpartyName: 'Example Cafe'};
const EXAMPLE_SHOP = {description: 'Example Shop', counterpartyName: 'Example Shop'};
const UNCATEGORIZED = {category: null, categoryStatus: 'FAILED', categorySource: null};

type Category = BankTransactionCategorizationResult['category'];

/** Calls for a row that stay open until finished, then answer it with `category`. */
const pausedCalls: {id: string; category: Category; taken: boolean; start: () => void; finished: Promise<void>}[] = [];

async function answer(
	inputs: readonly BankTransactionCategorizationInput[],
): Promise<BankTransactionCategorizationResult[]> {
	const paused = pausedCalls.find(({id, taken}) => !taken && inputs.some(({correlationId}) => correlationId === id));
	if (paused) {
		paused.taken = true;
		paused.start();
		await paused.finished;
	}
	return inputs.map(({correlationId}) => ({
		correlationId,
		category: paused?.id === correlationId ? paused.category : 'GROCERIES',
		confidence: 0.75,
		provider: 'claude-api',
		model: 'test-model',
	}));
}

// Replaced before the app starts, so no test reaches a model.
const categorize = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize')
	.mockImplementation(answer);

/** A row the model categorized, with everything it stored about its answer. */
function modelRow(bookingDate: string, amount: string, overrides: DeepPartial<BankTransaction> = {}) {
	const hash = randomUUID();
	return bookedRow(bookingDate, amount, {
		...EXAMPLE_CAFE,
		categoryInputHash: hash,
		categoryAppliedInputHash: hash,
		categoryConfidence: '0.625',
		categoryProvider: 'claude-api',
		categoryModel: 'test-model',
		categoryPromptVersion: 'test-prompt',
		categorySuggestions: ['GROCERIES', 'EATING_OUT'],
		categorySearchTrace: {
			queries: ['example cafe'],
			sourceDomains: ['example.test'],
			evidenceType: 'PURCHASE_CONTEXT',
		},
		categoryUpdatedAt: new Date('2026-09-11T08:00:00.123Z'),
		...overrides,
	});
}

describe('Undo a correction', () => {
	jest.setTimeout(30_000);

	let app: INestApplication<Server>;
	let fixtures: BankingFixtures;

	beforeAll(async () => {
		app = getApp();
		// Requests that overlap need one listener.
		await app.listen(0, '127.0.0.1');
		fixtures = new BankingFixtures(app);
	});

	afterAll(() => categorize.mockRestore());

	/** Finished after each test too, so a failed one never leaves the queue's only worker waiting. */
	const openCalls: (() => void)[] = [];
	const openFaults: (() => Promise<unknown>)[] = [];

	afterEach(async () => {
		for (const recover of openFaults.splice(0)) await recover();
		for (const finish of openCalls.splice(0)) finish();
		pausedCalls.length = 0;
	});

	const undoPath = (undoId: string) => `/bank-transactions/undo/${undoId}`;

	/** An owner with the given rows. `stored` reads them back, without the row's own write time. */
	async function seed<Name extends string>(values: Record<Name, DeepPartial<BankTransaction>>) {
		const {owner, agent, connection, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const names = Object.keys(values) as Name[];
		const ids = {} as Record<Name, string>;
		for (const name of names) ids[name] = (await fixtures.createTransaction(bankAccount, values[name])).id;
		const read = async (name: Name) => {
			const {updatedAt: _, ...row} = await fixtures.transactions.findOneByOrFail({id: ids[name]});
			return row;
		};
		const stored = async () =>
			Object.fromEntries(
				await Promise.all(names.map(async (name) => [name, await read(name)] as const)),
			) as Record<Name, Awaited<ReturnType<typeof read>>>;
		return {owner, agent, connection, bankAccount, ids, read, stored};
	}

	it('takes back a category with the rows that followed it, and what the owner chose is no longer a hint', async () => {
		const {agent, bankAccount, ids, stored} = await seed({
			corrected: modelRow('2026-09-10', '-10.00'),
			follower: modelRow('2026-09-09', '-11.00', {category: 'GROCERIES'}),
			uncategorized: modelRow('2026-09-08', '-12.00', {...UNCATEGORIZED, categoryLastError: 'Example failure'}),
			notSelected: modelRow('2026-09-07', '-13.00'),
		});
		const before = await stored();

		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower, ids.uncategorized]})
			.expect(200);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 3, skipped: 0});

		expect(await stored()).toEqual(before);
		const next = await fixtures.createTransaction(
			bankAccount,
			bookedRow('2026-09-12', '-14.00', {...EXAMPLE_CAFE, ...UNCATEGORIZED, categoryStatus: 'PENDING'}),
		);
		categorize.mockClear();
		await app.get(CategorizationPipeline).processTransactionJob([next.id]);
		expect(categorize.mock.calls.flatMap(([inputs]) => inputs)).toEqual([
			expect.objectContaining({correlationId: next.id}),
		]);
		expect(categorize.mock.calls[0][0][0]).not.toHaveProperty('previousManualCategories');
	});

	/** The next call to the model for this row stays open until `finish`, which answers it with `category`. */
	function pauseCallFor(id: string, category: Category) {
		let start!: () => void;
		const calling = new Promise<void>((resolve) => (start = resolve));
		let finish!: () => void;
		const finished = new Promise<void>((resolve) => (finish = resolve));
		openCalls.push(finish);
		pausedCalls.push({id, category, taken: false, start, finished});
		return {calling, finish};
	}

	it('takes back a bulk category on every row the filter matched, its follow-ups and the rows the model answered since', async () => {
		const {agent, read, stored} = await seed({
			// Matched by the filter: the model's, uncategorized, and an earlier choice of the owner's.
			cafe: modelRow('2026-09-10', '-10.00'),
			uncategorized: modelRow('2026-09-09', '-11.00', UNCATEGORIZED),
			shop: modelRow('2026-09-08', '-12.00', EXAMPLE_SHOP),
			chosen: modelRow('2026-09-07', '-13.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			// The cafe's choices then disagree, so nothing follows there; the shop's agree, so its other row follows.
			shopFollower: modelRow('2026-08-08', '-14.00', EXAMPLE_SHOP),
			cafeChoice: modelRow('2026-08-07', '-15.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			cafeFromHistory: modelRow('2026-08-06', '-16.00', {category: 'HEALTH', categorySource: 'HISTORY'}),
		});
		const before = await stored();

		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, category: 'TRAVEL', scope: 'ALL'})
			.expect(200);

		await waitFor(
			() => read('cafeFromHistory'),
			(row) => row.categoryStatus === 'COMPLETED' && row.categorySource === 'AI',
		);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 6, skipped: 0});

		expect(await stored()).toEqual(before);
	});

	it('takes a tag back only from the rows the bulk tag added it to', async () => {
		const {agent, ids} = await seed({
			tagged: modelRow('2026-09-10', '-10.00'),
			carriedAlready: modelRow('2026-09-09', '-11.00'),
			takenOffSince: modelRow('2026-09-08', '-12.00'),
			deletedSince: modelRow('2026-09-07', '-13.00'),
			addedAgainSince: modelRow('2026-09-06', '-14.00'),
		});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const setTags = (id: string, tagIds: string[]) =>
			agent.put(`/bank-transactions/${id}/tags`).send({tagIds}).expect(200);
		const tagsOf = async (id: string) => (await agent.get(`/bank-transactions/${id}`).expect(200)).body.tags;
		await setTags(ids.carriedAlready, [tag.id]);

		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, tagId: tag.id})
			.expect(200);
		await setTags(ids.takenOffSince, []);
		await setTags(ids.addedAgainSince, []);
		await setTags(ids.addedAgainSince, [tag.id]);
		await setTags(ids.tagged, [tag.id]);
		await fixtures.transactions.delete(ids.deletedSince);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 3});

		expect(await tagsOf(ids.tagged)).toEqual([]);
		expect(await tagsOf(ids.addedAgainSince)).toEqual([expect.objectContaining({id: tag.id})]);
		expect(await tagsOf(ids.takenOffSince)).toEqual([]);
		expect(await tagsOf(ids.carriedAlready)).toEqual([expect.objectContaining({id: tag.id})]);
	});

	it('leaves a row whose own tag was merged into the bulk tag since alone', async () => {
		const {agent, ids} = await seed({
			tagged: modelRow('2026-09-10', '-10.00'),
			merged: modelRow('2026-09-09', '-11.00'),
		});
		const createTag = async (name: string) => (await agent.post('/tags').send({name}).expect(201)).body.id;
		const kept = await createTag('Example trip');
		const other = await createTag('Example holiday');
		await agent
			.put(`/bank-transactions/${ids.merged}/tags`)
			.send({tagIds: [other]})
			.expect(200);
		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: Object.values(ids), tagId: kept})
			.expect(200);
		await agent.post(`/tags/${other}/merge`).send({intoTagId: kept}).expect(200);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 1});

		const merged = await agent.get(`/bank-transactions/${ids.merged}`).expect(200);
		expect(merged.body.tags).toEqual([expect.objectContaining({id: kept})]);
	});

	it('leaves every row alone when the tag was deleted since', async () => {
		const {agent, ids} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [ids.shop], tagId: tag.id})
			.expect(200);
		await agent.delete(`/tags/${tag.id}`).expect(204);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 0, skipped: 1});
	});

	it.each([true, false])(
		'takes back leaving rows out of totals (%s) where it still stands',
		async (leftOutOfTotals) => {
			const {agent, ids, read} = await seed({
				changed: modelRow('2026-09-10', '-10.00', {leftOutOfTotals: !leftOutOfTotals}),
				soAlready: modelRow('2026-09-09', '-11.00', {leftOutOfTotals}),
				changedBackSince: modelRow('2026-09-08', '-12.00', {leftOutOfTotals: !leftOutOfTotals}),
				changedTwiceSince: modelRow('2026-09-07', '-13.00', {leftOutOfTotals: !leftOutOfTotals}),
			});
			const saved = await agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, leftOutOfTotals})
				.expect(200);
			const setOne = (id: string, value: boolean) =>
				agent.patch(`/bank-transactions/${id}/left-out-of-totals`).send({leftOutOfTotals: value}).expect(200);
			await setOne(ids.changedBackSince, !leftOutOfTotals);
			await setOne(ids.changedTwiceSince, !leftOutOfTotals);
			await setOne(ids.changedTwiceSince, leftOutOfTotals);
			await setOne(ids.changed, leftOutOfTotals);

			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 2});

			expect((await read('changed')).leftOutOfTotals).toBe(!leftOutOfTotals);
			expect((await read('soAlready')).leftOutOfTotals).toBe(leftOutOfTotals);
			expect((await read('changedBackSince')).leftOutOfTotals).toBe(!leftOutOfTotals);
			expect((await read('changedTwiceSince')).leftOutOfTotals).toBe(leftOutOfTotals);
		},
	);

	it('leaves rows recognized as an own transfer or deleted since alone', async () => {
		const {agent, ids, read} = await seed({
			kept: modelRow('2026-09-10', '-10.00'),
			ownTransfer: modelRow('2026-09-09', '-11.00'),
			deleted: modelRow('2026-09-08', '-12.00'),
		});
		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({transactionIds: Object.values(ids), category: 'TRAVEL', scope: 'SELECTED'})
			.expect(200);
		// As own-transfer recognition leaves a row after a sync brought its other leg.
		await fixtures.transactions.update(ids.ownTransfer, {ownTransferEvidence: 'IBAN'});
		await fixtures.transactions.delete(ids.deleted);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 2});

		expect(await read('kept')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
		expect(await read('ownTransfer')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	it.each([
		{how: 'applied to', category: 'TRAVEL'},
		{how: 'sent back to the model', category: 'NEEDS_REVIEW'},
	])('leaves a row the category was $how alone once it carries a choice moved there since', async ({category}) => {
		const {agent, ids, read} = await seed({
			corrected: modelRow('2026-09-10', '-10.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			follower: modelRow('2026-09-09', '-11.00', {category: 'HEALTH', categorySource: 'HISTORY'}),
		});
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category, applyToTransactionIds: [ids.follower]})
			.expect(200);

		await waitFor(
			() => read('follower'),
			(row) => row.categoryStatus === 'COMPLETED',
		);
		// As sync leaves a row that takes over a removed imported one with the owner's choice on it.
		await fixtures.transactions.update(ids.follower, {category: 'GIFTS_AND_DONATIONS', categorySource: 'MANUAL'});

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 1});

		expect(await read('corrected')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});
		expect(await read('follower')).toMatchObject({category: 'GIFTS_AND_DONATIONS', categorySource: 'MANUAL'});
	});

	it('restores a row whose bank text a sync changed since, and lets the model check the new text', async () => {
		const {owner, agent, connection, bankAccount} = await seed({});
		const writer = app.get(AccountHistoryWriterService);
		const sync = (description: string) =>
			writer.write(owner.id, {}, (write) =>
				writer.recordBankFetch(write, {
					bankAccount,
					connection,
					transactions: [
						{
							amount: '10.00',
							currency: 'EUR',
							creditDebitIndicator: 'DBIT',
							status: 'BOOK',
							bookingDate: '2026-09-10',
							valueDate: '2026-09-10',
							description,
						} satisfies EnableBankingTransaction,
					],
					fetchOptions: {strategy: 'default', dateFrom: '2026-09-01'},
					succeeded: true,
					complete: true,
					fetchedThrough: '2026-09-11',
				}),
			);
		await sync('Example Cafe');
		const {id} = await fixtures.transactions.findOneByOrFail({bankAccountId: bankAccount.id});
		const read = () => fixtures.transactions.findOneByOrFail({id});
		await fixtures.transactions.update(id, {
			category: 'EATING_OUT',
			categoryStatus: 'COMPLETED',
			categorySource: 'AI',
		});
		const saved = await agent.patch(`/bank-transactions/${id}/category`).send({category: 'TRAVEL'}).expect(200);
		await sync('Example Bakery');
		expect(await read()).toMatchObject({
			description: 'Example Bakery',
			category: 'TRAVEL',
			categorySource: 'MANUAL',
		});
		const {calling, finish} = pauseCallFor(id, 'GROCERIES');

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

		await calling;
		expect(await read()).toMatchObject({
			category: 'EATING_OUT',
			categorySource: 'AI',
			categoryStatus: 'PROCESSING',
		});
		finish();
		await waitFor(read, (row) => row.category === 'GROCERIES' && row.categoryStatus === 'COMPLETED');
	});

	it('returns a row the model was working on to waiting, and refuses the answer that was already on its way', async () => {
		const {agent, ids, read} = await seed({
			waiting: modelRow('2026-09-10', '-10.00', {...UNCATEGORIZED, categoryStatus: 'PENDING'}),
		});
		const late = pauseCallFor(ids.waiting, 'HEALTH');
		// Another worker than the queue's, so both can hold the row one after the other.
		const otherWorker = app.get(CategorizationPipeline).processTransactionJob([ids.waiting]);
		await late.calling;
		const saved = await agent
			.patch(`/bank-transactions/${ids.waiting}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		const next = pauseCallFor(ids.waiting, 'GROCERIES');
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
		const {agent, ids, read} = await seed({
			waiting: modelRow('2026-09-10', '-10.00', {...UNCATEGORIZED, categoryStatus: 'PENDING'}),
		});
		// The stored hash is the one the worker computes, as after a sync, so a job for the restored row would be identical.
		const loaded = await fixtures.transactions.findOneOrFail({
			where: {id: ids.waiting},
			relations: {bankAccount: {bankConnection: true}},
		});
		await fixtures.transactions.update(ids.waiting, {
			categoryInputHash: createBankTransactionCategorizationInputHash(loaded),
		});
		const late = pauseCallFor(ids.waiting, 'HEALTH');
		await app.get(CategorizationScheduler).enqueueForTransactions([ids.waiting]);
		await late.calling;
		const saved = await agent
			.patch(`/bank-transactions/${ids.waiting}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});
		expect(await read('waiting')).toMatchObject({category: null, categorySource: null, categoryStatus: 'PENDING'});

		late.finish();

		expect(
			await waitFor(
				() => read('waiting'),
				(row) => row.categoryStatus === 'COMPLETED',
			),
		).toMatchObject({category: 'GROCERIES', categorySource: 'AI'});
	});

	it('restores a row a correction sent back to the model, whose late answer then changes nothing', async () => {
		const {agent, ids, read, stored} = await seed({
			corrected: modelRow('2026-09-10', '-10.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			follower: modelRow('2026-09-09', '-11.00', {category: 'HEALTH', categorySource: 'HISTORY'}),
		});
		const before = await stored();
		const late = pauseCallFor(ids.follower, 'GROCERIES');
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'NEEDS_REVIEW', applyToTransactionIds: [ids.follower]})
			.expect(200);
		await late.calling;
		expect((await read('follower')).categoryStatus).toBe('PROCESSING');

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
		const released = jest.spyOn(app.get(CategorizationPipeline)['limits'], 'release');
		late.finish();
		// The worker gives back the unused answer's unit once it has tried to store it.
		await waitFor(
			async () => released.mock.calls.flatMap(([rows]) => rows.map(({id}) => id)),
			(givenBack) => givenBack.includes(ids.follower),
		);
		released.mockRestore();

		expect(await stored()).toEqual(before);
	});

	it.each([
		{edit: 'leaving it out of totals', correction: 'category'},
		{edit: 'a note', correction: 'category'},
		{edit: 'deleting its tag', correction: 'category'},
		{edit: 'a tag', correction: 'left-out'},
		{edit: 'merging its tag', correction: 'left-out'},
		{edit: 'marking it an own transfer', correction: 'tag'},
	] as const)('leaves a row alone after $edit since a $correction correction', async ({edit, correction}) => {
		const {agent, ids, read} = await seed({
			edited: modelRow('2026-09-10', '-10.00'),
			untouched: modelRow('2026-09-09', '-11.00'),
		});
		const createTag = async (name: string): Promise<string> =>
			(await agent.post('/tags').send({name}).expect(201)).body.id;
		const ownTag = await createTag('Example holiday');
		const bulkTag = await createTag('Example trip');
		const path = `/bank-transactions/${ids.edited}`;
		await agent
			.put(`${path}/tags`)
			.send({tagIds: [ownTag]})
			.expect(200);
		const transactionIds = [ids.edited, ids.untouched];
		const corrections = {
			category: () =>
				agent
					.patch('/bank-transactions/bulk-category')
					.send({transactionIds, category: 'TRAVEL', scope: 'SELECTED'}),
			'left-out': () =>
				agent.patch('/bank-transactions/bulk-left-out-of-totals').send({transactionIds, leftOutOfTotals: true}),
			tag: () => agent.patch('/bank-transactions/bulk-tag').send({transactionIds, tagId: bulkTag}),
		};
		const edits = {
			'leaving it out of totals': () =>
				agent.patch(`${path}/left-out-of-totals`).send({leftOutOfTotals: true}).expect(200),
			'a note': () => agent.patch(`${path}/note`).send({note: 'Example note'}).expect(200),
			'deleting its tag': () => agent.delete(`/tags/${ownTag}`).expect(204),
			'a tag': () =>
				agent
					.put(`${path}/tags`)
					.send({tagIds: [ownTag, bulkTag]})
					.expect(200),
			'merging its tag': () => agent.post(`/tags/${ownTag}/merge`).send({intoTagId: bulkTag}).expect(200),
			'marking it an own transfer': () =>
				agent.patch(`${path}/own-transfer`).send({override: 'MARKED'}).expect(200),
		};
		const {body: saved} = await corrections[correction]().expect(200);
		const corrected = await read('edited');
		await edits[edit]();

		await agent.post(undoPath(saved.undoId)).expect(200, {restored: 1, skipped: 1});

		const now = await read('edited');
		if (correction === 'category') expect(now.category).toBe(corrected.category);
		if (correction === 'left-out') expect(now.leftOutOfTotals).toBe(true);
		if (correction === 'tag') {
			const {body} = await agent.get(path).expect(200);
			expect(body.tags).toContainEqual(expect.objectContaining({id: bulkTag}));
		}
	});

	it('keeps a row in the correction when the owner saves its own-transfer choice unchanged', async () => {
		const {agent, ids} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const saved = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [ids.shop], leftOutOfTotals: true})
			.expect(200);
		// Recognition doesn't count the row, so unmarking it keeps no decision.
		await agent.patch(`/bank-transactions/${ids.shop}/own-transfer`).send({override: 'UNMARKED'}).expect(200);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});
	});

	it('leaves both legs of an own transfer alone after the owner unmarked one of them', async () => {
		const {owner, agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(bankAccount.id, {name: 'Jane Example'});
		const savings = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			name: 'Jane Example',
		});
		const outgoing = await fixtures.createTransaction(bankAccount, {
			bookingDate: '2026-08-12',
			valueDate: '2026-08-12',
			amount: '-75.00',
			amountInBaseCurrency: '-75.00',
			description: 'SEPA Overboeking Naam: Jane Example Omschrijving: Savings',
			counterpartyName: 'Jane Example',
		});
		const incoming = await fixtures.createTransaction(savings, {
			bookingDate: '2026-08-13',
			valueDate: '2026-08-13',
			amount: '75.00',
			amountInBaseCurrency: '75.00',
			creditDebitIndicator: 'CRDT',
			description: 'Payment from Jane Example',
		});
		await app.get(DataSource).transaction((manager) => recomputeOwnTransfersAndCategories(manager, owner.id));
		const legs = [outgoing.id, incoming.id];
		const counterpartOf = async (id: string) =>
			(await fixtures.transactions.findOneByOrFail({id})).ownTransferCounterpartId;
		expect(await counterpartOf(incoming.id)).toBe(outgoing.id);
		const {body: tag} = await agent.post('/tags').send({name: 'Example savings'}).expect(201);
		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: legs, tagId: tag.id})
			.expect(200);
		await agent.patch(`/bank-transactions/${outgoing.id}/own-transfer`).send({override: 'UNMARKED'}).expect(200);
		// Recognition pairs the other leg with nothing now.
		expect(await counterpartOf(incoming.id)).toBeNull();

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 0, skipped: 2});

		const {body: other} = await agent.get(`/bank-transactions/${incoming.id}`).expect(200);
		expect(other.tags).toEqual([expect.objectContaining({id: tag.id})]);
	});

	/**
	 * The database refuses to fill this row from history until `recover`, so the queue keeps retrying. `retry` lifts the
	 * fault and waits until the queue has run the queued follow-up, which it deletes once done.
	 */
	async function failFollowUpOf(id: string) {
		const dataSource = app.get(DataSource);
		await dataSource.query(`CREATE FUNCTION fail_follow_up() RETURNS trigger LANGUAGE plpgsql AS
			$$ BEGIN RAISE EXCEPTION 'follow-up refused'; END $$`);
		await dataSource.query(`CREATE TRIGGER fail_follow_up BEFORE UPDATE ON "bank_transactions" FOR EACH ROW
			WHEN (NEW."id" = '${id}' AND NEW."categorySource" = 'HISTORY') EXECUTE FUNCTION fail_follow_up()`);
		const recover = () => dataSource.query('DROP FUNCTION IF EXISTS fail_follow_up CASCADE');
		openFaults.push(recover);
		const queue = app.get<Queue>(getQueueToken(BANK_TRANSACTION_CATEGORIZATION_QUEUE));
		const retry = async () => {
			const [queued] = await waitFor(
				async () =>
					(await queue.getJobs(['waiting', 'prioritized', 'delayed', 'active'])).filter(
						(job) => job?.name === APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB,
					),
				(jobs) => jobs.length === 1,
			);
			await recover();
			// Its first retry comes after five seconds.
			await waitFor(
				() => queue.getJob(queued.id!),
				(job) => job === undefined,
				20_000,
			);
		};
		return {recover, retry};
	}

	it.each([{when: 'with the save'}, {when: 'on a retry'}])(
		'gives a follow-up the category the preview offered $when, and takes it back',
		async ({when}) => {
			const {agent, ids, read, stored} = await seed({
				corrected: modelRow('2026-09-10', '-10.00', {category: 'TRAVEL', categorySource: 'MANUAL'}),
				remainingChoice: modelRow('2026-09-09', '-11.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
				follower: modelRow('2026-09-08', '-12.00'),
				notSelected: modelRow('2026-09-07', '-13.00'),
			});
			const before = await stored();
			const path = `/bank-transactions/${ids.corrected}`;
			const preview = await agent.get(`${path}/category-impact?category=NEEDS_REVIEW`).expect(200);
			expect(preview.body).toMatchObject({action: 'APPLY', category: 'HEALTH'});
			const fault = when === 'on a retry' ? await failFollowUpOf(ids.follower) : null;

			const saved = await agent
				.patch(`${path}/category`)
				.send({category: 'NEEDS_REVIEW', applyToTransactionIds: [ids.follower]})
				.expect(200);
			if (fault) {
				expect(await read('follower')).toEqual(before.follower);
				await fault.retry();
			}

			expect(await read('corrected')).toMatchObject({category: 'NEEDS_REVIEW', categorySource: 'MANUAL'});
			expect(await read('follower')).toMatchObject({category: 'HEALTH', categorySource: 'HISTORY'});
			expect(await read('notSelected')).toEqual(before.notSelected);
			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
			expect(await stored()).toEqual(before);
		},
	);

	const seedFollowUp = () =>
		seed({
			corrected: modelRow('2026-09-10', '-10.00', {category: 'TRAVEL', categorySource: 'MANUAL'}),
			follower: modelRow('2026-09-09', '-11.00'),
			shop: modelRow('2026-09-08', '-12.00', EXAMPLE_SHOP),
		});

	it('takes back a retried follow-up of a save that changed nothing itself', async () => {
		const {agent, ids, read, stored} = await seedFollowUp();
		const before = await stored();
		const {retry} = await failFollowUpOf(ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
			.expect(200);
		expect(saved.body).toMatchObject({category: 'TRAVEL', undoId: expect.any(String)});
		await retry();
		expect(await read('follower')).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

		expect(await stored()).toEqual(before);
	});

	it.each([{gone: 'undone'}, {gone: 'undone and cleaned up'}])(
		'changes nothing on a retry once the correction is $gone',
		async ({gone}) => {
			const {agent, ids, stored} = await seedFollowUp();
			const before = await stored();
			const {retry} = await failFollowUpOf(ids.follower);
			const saved = await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
				.expect(200);
			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 0, skipped: 0});
			const now = jest.spyOn(app.get(Clock), 'now');
			try {
				if (gone === 'undone and cleaned up') {
					now.mockReturnValue(new Date(Date.now() + 26 * 60 * 60_000));
					await app.get(CorrectionUndoService).deleteOld();
					expect(await recorded(saved.body.undoId)).toBeUndefined();
				}
				await retry();
			} finally {
				now.mockRestore();
			}

			// The choice itself is unchanged and would still fill the row.
			expect(await stored()).toEqual(before);
		},
	);

	it.each([
		{past: 'its correction', newer: null, follower: 'TRAVEL'},
		{past: 'a newer correction of its merchant', newer: 'HEALTH', follower: 'HEALTH'},
	] as const)('applies a retried follow-up, unrecorded, once $past is past its hour', async ({newer, follower}) => {
		const {agent, ids, read} = await seedFollowUp();
		const {retry} = await failFollowUpOf(ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
			.expect(200);
		if (newer)
			await agent.patch(`/bank-transactions/${ids.corrected}/category`).send({category: newer}).expect(200);
		const now = jest.spyOn(app.get(Clock), 'now');
		try {
			now.mockReturnValue(new Date(Date.now() + 61 * 60_000));
			await retry();
		} finally {
			now.mockRestore();
		}

		expect(await read('follower')).toMatchObject({category: follower, categorySource: 'HISTORY'});
		expect(await recorded(saved.body.undoId)).toMatchObject({rows: 0});
	});

	it.each([{since: 'a retry recorded a row'}, {since: 'a join moved the row'}])(
		'holds the sync lease of every bank it restores, at a bank where $since while it waited',
		async ({since}) => {
			const {owner, agent, ids, read, stored} = await seed({corrected: modelRow('2026-09-10', '-10.00')});
			const otherBank = await fixtures.createConnection(owner);
			const otherAccount = await fixtures.createBankAccount(otherBank);
			const follower = await fixtures.createTransaction(otherAccount, modelRow('2026-09-09', '-11.00'));
			const readFollower = async () => {
				const {updatedAt: _, ...row} = await fixtures.transactions.findOneByOrFail({id: follower.id});
				return row;
			};
			const retried = since === 'a retry recorded a row';
			const fault = retried ? await failFollowUpOf(follower.id) : null;
			const before = {...(await stored()), follower: await readFollower()};
			const saved = await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category: 'TRAVEL', applyToTransactionIds: retried ? [follower.id] : []})
				.expect(200);
			const dataSource = app.get(DataSource);
			const leases = app.get(BankingConnectionLockService);
			const sync = await leases.acquire(otherBank.id);
			const corrections = dataSource.createQueryRunner();
			await corrections.startTransaction();
			try {
				await lockOwnerCorrections(corrections.manager, owner.id);
				if (fault) {
					await fault.recover();
					// The retry waits for the owner's corrections, and the undo behind it.
					await waitFor(
						() => lockWaits(dataSource),
						(waiting) => waiting === 1,
						20_000,
					);
				}
				const undo = agent.post(undoPath(saved.body.undoId)).then((response) => response);
				await waitFor(
					() => lockWaits(dataSource),
					(waiting) => waiting === (fault ? 2 : 1),
				);
				// As a join moves an imported row to the synced account that stands in for it.
				if (!fault) await fixtures.transactions.update(ids.corrected, {bankAccountId: otherAccount.id});
				await corrections.commitTransaction();

				// A sync holds that bank for longer than the undo waits.
				expect((await undo).status).toBe(409);
				expect(await read('corrected')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
				if (fault) expect(await readFollower()).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});
			} finally {
				if (corrections.isTransactionActive) await corrections.rollbackTransaction();
				await corrections.release();
				sync.stop();
				await sync.release();
			}

			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: fault ? 2 : 1, skipped: 0});

			const {corrected, follower: followerNow} = {...(await stored()), follower: await readFollower()};
			expect(followerNow).toEqual(before.follower);
			expect({...corrected, bankAccountId: before.corrected.bankAccountId}).toEqual(before.corrected);
		},
	);

	it.each([
		{newer: 'the same merchant', row: 'corrected' as const, follower: {category: 'SHOPPING', categorySource: 'AI'}},
		{newer: 'another merchant', row: 'shop' as const, follower: {category: 'TRAVEL', categorySource: 'HISTORY'}},
	])('keeps a newer correction of $newer whole when an older follow-up is retried', async ({row, follower}) => {
		const {agent, ids, read, stored} = await seedFollowUp();
		const before = await stored();
		const {retry} = await failFollowUpOf(ids.follower);
		await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
			.expect(200);
		const newer = await agent
			.patch(`/bank-transactions/${ids[row]}/category`)
			.send({category: 'HEALTH'})
			.expect(200);
		await retry();
		expect(await read('follower')).toMatchObject(follower);

		await agent.post(undoPath(newer.body.undoId)).expect(200, {restored: 1, skipped: 0});

		expect(await read(row)).toEqual(before[row]);
		expect(await read('follower')).toMatchObject(follower);
	});

	it.each([
		{second: 'single', path: (id: string) => `/bank-transactions/${id}/category`},
		{second: 'bulk', path: () => '/bank-transactions/bulk-category'},
	])('plans the follow-up of overlapping saves from both choices (single and $second)', async ({second, path}) => {
		const {owner, agent, ids, read} = await seed({
			first: modelRow('2026-09-10', '-10.00'),
			second: modelRow('2026-09-09', '-11.00'),
			follower: modelRow('2026-09-08', '-12.00', {category: 'HEALTH', categorySource: 'HISTORY'}),
		});
		const dataSource = app.get(DataSource);
		const change = dataSource.createQueryRunner();
		await change.startTransaction();
		await lockReportingCurrencyForChange(change.manager, owner.id);
		const saves = Promise.all([
			agent
				.patch(`/bank-transactions/${ids.first}/category`)
				.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
				.expect(200),
			agent
				.patch(path(ids.second))
				.send(
					second === 'bulk'
						? {transactionIds: [ids.second], category: 'EATING_OUT', scope: 'ALL'}
						: {category: 'EATING_OUT', applyToTransactionIds: [ids.follower]},
				)
				.expect(200),
		]);
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 2,
			);
		} finally {
			await change.commitTransaction();
			await change.release();
		}
		await saves;

		// The choices disagree, so the model decides.
		await waitFor(
			() => read('follower'),
			(row) => row.categorySource === 'AI' && row.category === 'GROCERIES',
		);
	});

	it('writes no row when the same category is saved again, and answers as for a change', async () => {
		const {agent, ids, stored} = await seed({
			chosen: modelRow('2026-09-10', '-10.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			otherChoice: modelRow('2026-09-09', '-11.00', {category: 'TRAVEL', categorySource: 'MANUAL'}),
			// Waiting for the model since an earlier correction.
			waiting: modelRow('2026-09-08', '-12.00', {
				category: 'HEALTH',
				categorySource: 'HISTORY',
				categoryStatus: 'PENDING',
			}),
		});
		const model = pauseCallFor(ids.waiting, 'GROCERIES');
		const {waiting: _, ...before} = await stored();

		const one = await agent
			.patch(`/bank-transactions/${ids.chosen}/category`)
			.send({category: 'HEALTH'})
			.expect(200);
		expect(one.body).toMatchObject({id: ids.chosen, category: 'HEALTH', categorySource: 'MANUAL'});
		expect(one.body).not.toHaveProperty('undoId');
		await agent
			.patch('/bank-transactions/bulk-category')
			.send({transactionIds: [ids.chosen], category: 'HEALTH', scope: 'ALL'})
			.expect(200, {updated: 2});

		await model.calling;
		expect(await stored()).toMatchObject(before);
	});

	it('answers a second undo as the first and leaves what the owner did since', async () => {
		const {agent, ids, read} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const {body: saved} = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [ids.shop], leftOutOfTotals: true})
			.expect(200);
		await agent.post(undoPath(saved.undoId)).expect(200, {restored: 1, skipped: 0});
		await agent
			.patch(`/bank-transactions/${ids.shop}/left-out-of-totals`)
			.send({leftOutOfTotals: true})
			.expect(200);

		await agent.post(undoPath(saved.undoId)).expect(200, {restored: 1, skipped: 0});

		expect((await read('shop')).leftOutOfTotals).toBe(true);
	});

	it('undoes only the newest of two corrections; one that changed nothing takes no place', async () => {
		const {agent, ids, read} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const correct = async (category: string) =>
			(await agent.patch(`/bank-transactions/${ids.shop}/category`).send({category}).expect(200)).body.undoId;
		const first = await correct('TRAVEL');
		const second = await correct('HEALTH');
		expect(await correct('HEALTH')).toBeUndefined();

		expect(await recorded(first)).toEqual({rows: 0, correction: null});
		const refused = await agent.post(undoPath(first)).expect(410);
		expect(refused.body).toEqual({
			statusCode: 410,
			code: 'undo_replaced',
			message: "You've made another change since, so this one can't be undone.",
		});
		expect(await read('shop')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});

		await agent.post(undoPath(second)).expect(200, {restored: 1, skipped: 0});
		expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
		expect(await recorded(second)).toEqual({rows: 0, correction: null});
		// Chosen by hand again, the first category is a newer choice than the one it equals.
		await correct('HEALTH');
		await correct('TRAVEL');
		await agent.post(undoPath(first)).expect(410);
		expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	it('leaves one of two simultaneous corrections to undo', async () => {
		const {agent, ids} = await seed({
			shop: modelRow('2026-09-10', '-10.00'),
			cafe: modelRow('2026-09-09', '-11.00'),
		});
		const saved = await Promise.all(
			[ids.shop, ids.cafe].map((id) =>
				agent.patch(`/bank-transactions/${id}/category`).send({category: 'TRAVEL'}).expect(200),
			),
		);

		const undone = [];
		for (const {body} of saved) undone.push((await agent.post(undoPath(body.undoId))).status);

		expect(undone.sort()).toEqual([200, 410]);
	});

	it('undoes a correction for one hour, then says so, and forgets it after another day', async () => {
		const {agent, ids, read} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const correct = async (category: string) =>
			(await agent.patch(`/bank-transactions/${ids.shop}/category`).send({category}).expect(200)).body.undoId;
		const minutesLater = (minutes: number) => new Date(Date.now() + minutes * 60_000);
		const now = jest.spyOn(app.get(Clock), 'now');
		try {
			const inTime = await correct('TRAVEL');
			now.mockReturnValue(minutesLater(59));
			await app.get(CorrectionUndoService).deleteOld();
			await agent.post(undoPath(inTime)).expect(200, {restored: 1, skipped: 0});

			const late = await correct('TRAVEL');
			now.mockReturnValue(minutesLater(61));
			const refused = await agent.post(undoPath(late)).expect(410);
			expect(refused.body).toEqual({
				statusCode: 410,
				code: 'undo_expired',
				message: 'A change can be undone for one hour. That hour has passed.',
			});
			expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});

			await app.get(CorrectionUndoService).deleteOld();
			expect(await recorded(late)).toEqual({rows: 0, correction: null});
			await agent.post(undoPath(late)).expect(410);
			now.mockReturnValue(minutesLater(26 * 60));
			await app.get(CorrectionUndoService).deleteOld();
			await agent.post(undoPath(late)).expect(404);
		} finally {
			now.mockRestore();
		}
	});

	/** What is kept of a correction beside its owner, counts and times; undefined when nothing is. */
	const recorded = async (undoId: string) => {
		const [found] = await app.get(DataSource).query<Array<{rows: number; correction: unknown}>>(
			`SELECT undo."correction", (
				SELECT COUNT(*)::int FROM "correction_undo_rows" recorded WHERE recorded."undoId" = undo."id"
			) AS "rows" FROM "correction_undos" undo WHERE undo."id" = $1`,
			[undoId],
		);
		return found;
	};

	it('deletes the undo records with the account', async () => {
		const {owner, agent, ids} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const {body: saved} = await agent
			.patch(`/bank-transactions/${ids.shop}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		expect(await recorded(saved.undoId)).toMatchObject({rows: 1});

		await app.get(AccountDeletionService).remove(owner, {farewell: false});

		expect(await recorded(saved.undoId)).toBeUndefined();
		expect(
			await app.get(DataSource).query(`SELECT 1 FROM "correction_undo_rows" WHERE "undoId" = $1`, [saved.undoId]),
		).toEqual([]);
	});

	it("waits with every correction for a reporting-currency change, refusing what is not the owner's at once, and with an undo for a running sync", async () => {
		const {owner, agent, connection, ids, read} = await seed({
			shop: modelRow('2026-09-10', '-10.00'),
			cafe: modelRow('2026-09-09', '-11.00'),
			market: modelRow('2026-09-08', '-12.00'),
		});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const other = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const {body: otherTag} = await other.agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const {merchantKey} = await fixtures.transactions.findOneByOrFail({id: ids.shop});
		const dataSource = app.get(DataSource);
		const change = dataSource.createQueryRunner();
		await change.startTransaction();
		await lockReportingCurrencyForChange(change.manager, owner.id);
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
			app.get(CategorizationScheduler).enqueueManualCategoryFollowUp({
				accountId: owner.id,
				merchantKey: merchantKey!,
				transactionIds: [ids.shop],
			}),
		]);
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 4,
			);
			const foreign = [other.ids.shop];
			await agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({transactionIds: foreign, leftOutOfTotals: true})
				.expect(404);
			await agent.patch('/bank-transactions/bulk-tag').send({transactionIds: foreign, tagId: tag.id}).expect(404);
			await agent
				.patch('/bank-transactions/bulk-tag')
				.send({transactionIds: [ids.shop], tagId: otherTag.id})
				.expect(404);
		} finally {
			await change.commitTransaction();
			await change.release();
		}
		await saves;

		const {body: saved} = await agent
			.patch(`/bank-transactions/${ids.market}/category`)
			.send({category: 'HEALTH'})
			.expect(200);
		const leases = app.get(BankingConnectionLockService);
		const sync = await leases.acquire(connection.id);
		const acquire = leases.acquire.bind(leases);
		let asked!: () => void;
		const undoAsks = new Promise<void>((resolve) => (asked = resolve));
		const lease = jest.spyOn(leases, 'acquire').mockImplementationOnce(async (...args) => {
			asked();
			return acquire(...args);
		});
		const undo = agent.post(undoPath(saved.undoId)).expect(200, {restored: 1, skipped: 0});
		const undone = undo.then(() => undefined);
		try {
			await undoAsks;
			expect((await read('market')).category).toBe('HEALTH');
		} finally {
			sync.stop();
			await sync.release();
			lease.mockRestore();
		}
		await undone;
		expect((await read('market')).category).toBe('TRAVEL');
	});
});
