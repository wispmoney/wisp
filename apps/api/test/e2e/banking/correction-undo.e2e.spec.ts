import {INestApplication} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import {DataSource, DeepPartial} from 'typeorm';

import {Clock} from '@core/time/clock';
import {AccountDeletionService} from '@modules/account/account-deletion.service';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '@modules/banking/categorization/bank-transaction-categorization-input';
import type {
	BankTransactionCategorizationInput,
	BankTransactionCategorizationResult,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {CategorizationContextLoader} from '@modules/banking/categorization/categorization-context-loader.service';
import {CategorizationPipeline} from '@modules/banking/categorization/categorization-pipeline.service';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {ManualCategoryService} from '@modules/banking/categorization/manual-category.service';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {CorrectionUndoService} from '@modules/banking/corrections/correction-undo.service';
import type {EnableBankingTransaction} from '@modules/banking/enable-banking.types';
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

const answers = (inputs: readonly BankTransactionCategorizationInput[]): BankTransactionCategorizationResult[] =>
	inputs.map(({correlationId}) => ({
		correlationId,
		category: 'GROCERIES',
		confidence: 0.75,
		provider: 'claude-api',
		model: 'test-model',
	}));

// Replaced before the app starts, so no test reaches a model.
const categorize = jest
	.spyOn(ClaudeBankTransactionCategorizationProvider.prototype, 'categorize')
	.mockImplementation(async (inputs) => answers(inputs));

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

	afterEach(() => {
		for (const finish of openCalls.splice(0)) finish();
		categorize.mockReset();
		categorize.mockImplementation(async (inputs) => answers(inputs));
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

		expect(saved.body).toMatchObject({id: ids.corrected, category: 'TRAVEL', categorySource: 'MANUAL'});
		const after = await stored();
		expect(after.follower).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});
		expect(after.uncategorized).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});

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

	/** The next call to the model stays open until `finish`, which answers it with `category`. */
	function pauseNextCall(category: BankTransactionCategorizationResult['category']) {
		let started!: () => void;
		const calling = new Promise<void>((resolve) => (started = resolve));
		let finish!: () => void;
		const finished = new Promise<void>((resolve) => (finish = resolve));
		openCalls.push(finish);
		categorize.mockImplementationOnce(async (inputs) => {
			started();
			await finished;
			return answers(inputs).map((answer) => ({...answer, category}));
		});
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

		expect(saved.body).toEqual({updated: 6, undoId: expect.any(String)});
		expect(await read('shopFollower')).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});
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
		expect(saved.body).toEqual({updated: 3, undoId: expect.any(String)});
		await setTags(ids.takenOffSince, []);
		await fixtures.transactions.delete(ids.deletedSince);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 2});

		expect(await tagsOf(ids.tagged)).toEqual([]);
		expect(await tagsOf(ids.takenOffSince)).toEqual([]);
		expect(await tagsOf(ids.carriedAlready)).toEqual([expect.objectContaining({id: tag.id})]);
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
			});
			const saved = await agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, leftOutOfTotals})
				.expect(200);
			expect(saved.body).toEqual({updated: 2, undoId: expect.any(String)});
			await agent
				.patch(`/bank-transactions/${ids.changedBackSince}/left-out-of-totals`)
				.send({leftOutOfTotals: !leftOutOfTotals})
				.expect(200);

			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 1});

			expect((await read('changed')).leftOutOfTotals).toBe(!leftOutOfTotals);
			expect((await read('soAlready')).leftOutOfTotals).toBe(leftOutOfTotals);
			expect((await read('changedBackSince')).leftOutOfTotals).toBe(!leftOutOfTotals);
		},
	);

	it('leaves rows recognized as something else or deleted since alone, and keeps a note added since', async () => {
		const {agent, ids, read} = await seed({
			noted: modelRow('2026-09-10', '-10.00'),
			ownTransfer: modelRow('2026-09-09', '-11.00'),
			deleted: modelRow('2026-09-08', '-12.00'),
		});
		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({transactionIds: Object.values(ids), category: 'TRAVEL', scope: 'SELECTED'})
			.expect(200);
		await agent.patch(`/bank-transactions/${ids.noted}/note`).send({note: 'Example note'}).expect(200);
		await agent.patch(`/bank-transactions/${ids.ownTransfer}/own-transfer`).send({override: 'MARKED'}).expect(200);
		await fixtures.transactions.delete(ids.deleted);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 2});

		expect(await read('noted')).toMatchObject({category: 'SHOPPING', categorySource: 'AI', note: 'Example note'});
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
		const {calling, finish} = pauseNextCall('GROCERIES');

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
		const late = pauseNextCall('HEALTH');
		// Another worker than the queue's, so both can hold the row one after the other.
		const otherWorker = app.get(CategorizationPipeline).processTransactionJob([ids.waiting]);
		await late.calling;
		const saved = await agent
			.patch(`/bank-transactions/${ids.waiting}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		const next = pauseNextCall('GROCERIES');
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
		const late = pauseNextCall('HEALTH');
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
		const late = pauseNextCall('GROCERIES');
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

	describe('when the follow-up fails and is retried later', () => {
		const failFollowUp = () =>
			jest
				.spyOn(app.get(CategorizationContextLoader), 'loadManualCategoryCounts')
				.mockRejectedValueOnce(new Error('connection lost'));

		const seedFollowUp = () =>
			seed({
				corrected: modelRow('2026-09-10', '-10.00'),
				follower: modelRow('2026-09-09', '-11.00'),
				notSelected: modelRow('2026-09-08', '-12.00'),
			});

		it('keeps the choice, applies the retry only to the selected rows, and takes both back', async () => {
			const {agent, ids, read, stored} = await seedFollowUp();
			const before = await stored();
			failFollowUp();
			const saved = await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
				.expect(200);
			expect(await read('corrected')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
			await waitFor(
				() => read('follower'),
				(row) => row.categorySource === 'HISTORY',
			);
			expect(await read('notSelected')).toEqual(before.notSelected);

			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});

			expect(await stored()).toEqual(before);
		});

		it('changes nothing when the correction was undone before the retry', async () => {
			const {owner, agent, bankAccount, ids, stored} = await seedFollowUp();
			// Another choice of the owner's, which a retry that ignored the undo would apply.
			await fixtures.createTransaction(
				bankAccount,
				modelRow('2026-09-01', '-9.00', {category: 'HEALTH', categorySource: 'MANUAL'}),
			);
			const before = await stored();
			const queued = jest.spyOn(app.get(CategorizationScheduler), 'enqueueManualCategoryFollowUp');
			queued.mockResolvedValueOnce(undefined);
			failFollowUp();
			const saved = await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category: 'TRAVEL', applyToTransactionIds: [ids.follower]})
				.expect(200);
			const [job] = queued.mock.calls[0];
			queued.mockRestore();
			expect(job).toMatchObject({accountId: owner.id, transactionIds: [ids.follower]});
			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

			await app.get(ManualCategoryService).processManualCategoryFollowUp(job);

			expect(await stored()).toEqual(before);
		});

		it('fails a retry that fails again, so the queue tries once more', async () => {
			const {owner, ids} = await seedFollowUp();
			const {merchantKey} = await fixtures.transactions.findOneByOrFail({id: ids.corrected});
			failFollowUp();

			await expect(
				app.get(ManualCategoryService).processManualCategoryFollowUp({
					accountId: owner.id,
					merchantKey: merchantKey!,
					transactionIds: [ids.follower],
				}),
			).rejects.toThrow('connection lost');
		});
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

		const refused = await agent.post(undoPath(first)).expect(410);
		expect(refused.body).toEqual({
			statusCode: 410,
			code: 'undo_replaced',
			message: "You've made another change since, so this one can't be undone.",
		});
		expect(await read('shop')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});

		await agent.post(undoPath(second)).expect(200, {restored: 1, skipped: 0});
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
			expect(await recordedRows(late)).toBe(0);
			await agent.post(undoPath(late)).expect(410);
			now.mockReturnValue(minutesLater(26 * 60));
			await app.get(CorrectionUndoService).deleteOld();
			await agent.post(undoPath(late)).expect(404);
		} finally {
			now.mockRestore();
		}
	});

	const recordedRows = async (undoId: string) => {
		const [{count}] = await app
			.get(DataSource)
			.query(`SELECT COUNT(*)::int AS "count" FROM "correction_undo_rows" WHERE "undoId" = $1`, [undoId]);
		return count as number;
	};

	it('answers 404 to another owner, and deleting the account deletes its undo records', async () => {
		const {owner, agent, ids, read} = await seed({shop: modelRow('2026-09-10', '-10.00')});
		const other = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {body: saved} = await agent
			.patch(`/bank-transactions/${ids.shop}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);

		await other.agent.post(undoPath(saved.undoId)).expect(404);

		expect((await read('shop')).category).toBe('TRAVEL');
		expect(await recordedRows(saved.undoId)).toBe(1);
		await app.get(AccountDeletionService).remove(owner, {farewell: false});
		expect(await recordedRows(saved.undoId)).toBe(0);
		expect(
			await app.get(DataSource).query(`SELECT 1 FROM "correction_undos" WHERE "accountId" = $1`, [owner.id]),
		).toEqual([]);
	});

	it('waits with every correction for a reporting-currency change, and with an undo for a running sync', async () => {
		const {owner, agent, connection, ids, read} = await seed({
			shop: modelRow('2026-09-10', '-10.00'),
			cafe: modelRow('2026-09-09', '-11.00'),
			market: modelRow('2026-09-08', '-12.00'),
		});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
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
		]);
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 3,
			);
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
