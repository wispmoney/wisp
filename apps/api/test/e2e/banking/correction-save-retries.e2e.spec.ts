import type {TestBankTransactionInput} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import type TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';
import {BANK_TRANSACTION_CATEGORIZATION_QUEUE} from '@modules/banking/categorization/categorization-queue.constants';

import {enableAiCategorizationE2e, getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {
	EXAMPLE_CAFE,
	EXAMPLE_SHOP,
	answeredRow,
	chosenRow,
	deleteOldCorrections,
	failedRow,
	followingRow,
	mockCategorizationModel,
	refuseFollowUpOf,
	repairFollowUps,
	undoPath,
} from '../../utils/correction-undo-utils';
import {followUps, previewedBulkFollowUps} from '../../utils/follow-ups';
import {listenOnLoopback} from '../../utils/http-server';
import {waitForIdleQueue} from '../../utils/job-utils';
import {storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdRow, waitForLocks} from '../../utils/wait-utils';

enableAiCategorizationE2e();

const HOUR_MS = 60 * 60 * 1000;
const FOLLOW_UPS_CHANGED_AT_ONCE = 500;

describe('Send a correction again', () => {
	jest.setTimeout(60_000);

	const model = mockCategorizationModel();

	beforeAll(listenOnLoopback);

	afterEach(repairFollowUps);

	afterAll(() => jest.restoreAllMocks());

	const correct = (agent: TestAgent, path: string, body: object) =>
		agent.patch(`/bank-transactions/${path}`).send(body);

	const seedTagged = async () => {
		const seeded = await model.seed({
			cafe: answeredRow('2026-09-10', '-10.00'),
			follower: answeredRow('2026-09-09', '-11.00'),
			shop: answeredRow('2026-09-08', '-12.00', EXAMPLE_SHOP),
		});
		const {body: tag} = await seeded.agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const rows = async () => ({
			stored: await seeded.stored(),
			tags: await Promise.all(
				Object.values(seeded.ids).map(
					async (id) => (await seeded.agent.get(`/bank-transactions/${id}`).expect(200)).body.tags,
				),
			),
		});
		return {...seeded, tagId: tag.id as string, rows};
	};

	type Tagged = Awaited<ReturnType<typeof seedTagged>>;

	const CORRECTIONS = [
		{
			correction: 'a category and the similar rows ticked',
			updated: 2,
			request: ({ids}: Tagged) => ({
				path: `${ids.cafe}/category`,
				body: {category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower)},
			}),
		},
		{
			correction: 'a bulk category',
			updated: 3,
			request: ({ids}: Tagged) => ({
				path: 'bulk-category',
				body: {
					transactionIds: [ids.cafe, ids.shop],
					category: 'TRAVEL',
					followUps: followUps('TRAVEL', ids.follower),
				},
			}),
		},
		{
			correction: 'a bulk tag',
			updated: 3,
			request: ({ids, tagId}: Tagged) => ({
				path: 'bulk-tag',
				body: {transactionIds: Object.values(ids), tagId},
			}),
		},
		{
			correction: 'a bulk leaving out of totals',
			updated: 2,
			request: ({ids}: Tagged) => ({
				path: 'bulk-left-out-of-totals',
				body: {transactionIds: [ids.cafe, ids.shop], leftOutOfTotals: true},
			}),
		},
	];

	describe.each(CORRECTIONS)('$correction', ({updated, request}) => {
		it.each([
			{when: 'one after the other', together: false},
			{when: 'at the same time', together: true},
		])('changes nothing more and answers the same, with the same undo, $when', async ({together}) => {
			const seeded = await seedTagged();
			const {agent, rows} = seeded;
			const before = await rows();
			const {path, body} = request(seeded);
			const send = () => correct(agent, path, {...body, saveId}).expect(200);
			const saveId = randomUUID();

			const startedAt = Date.now();
			const first = send();
			const [one, other] = together ? await Promise.all([first, send()]) : [await first, await send()];
			const after = await rows();
			const last = await send();

			expect(one.body).toMatchObject({updated, undoId: expect.any(String)});
			const undoableFor = Date.parse(one.body.undoableUntil) - startedAt;
			expect(Math.abs(undoableFor - HOUR_MS)).toBeLessThan(30_000);
			expect(other.body).toEqual(one.body);
			expect(last.body).toEqual(one.body);
			expect(await rows()).toEqual(after);
			await agent.post(undoPath(one.body.undoId)).expect(200, {restored: updated, skipped: 0});
			expect(await rows()).toEqual(before);
		});

		it('refuses its id with a different change, and saves nothing', async () => {
			const seeded = await seedTagged();
			const {agent, rows} = seeded;
			const {path, body} = request(seeded);
			const saveId = randomUUID();
			await correct(agent, path, {...body, saveId}).expect(200);
			const after = await rows();

			for (const other of CORRECTIONS.map((correction) => correction.request(seeded))) {
				if (other.path === path) continue;
				await correct(agent, other.path, {...other.body, saveId}).expect(409, refusal(409, 'save_id_reused'));
			}
			const changed = 'category' in body ? {category: 'HEALTH'} : {transactionIds: [seeded.ids.follower]};
			await correct(agent, path, {...body, ...changed, saveId}).expect(409, refusal(409, 'save_id_reused'));

			expect(await rows()).toEqual(after);
		});
	});

	it('leaves the similar rows past the first 500 alone when a bulk category of all of them is sent again', async () => {
		const {agent} = await createOwner();
		const cafe = (index: number): TestBankTransactionInput =>
			bankRow(
				new Date(Date.UTC(2026, 7, 31 - (index % 200))).toISOString().slice(0, 10),
				`-${index + 1}.00`,
				EXAMPLE_CAFE,
			);
		const {ids} = await storeNamedRows(agent, {
			picked: bankRow('2026-09-10', '-1.00', EXAMPLE_CAFE),
			...Object.fromEntries(
				Array.from({length: FOLLOW_UPS_CHANGED_AT_ONCE + 5}, (_, index) => [`row${index}`, cafe(index)]),
			),
		});
		const inTravel = async () =>
			(await agent.get('/bank-transactions?filter[categories][]=TRAVEL&pagination[pageSize]=10').expect(200)).body
				.total as number;
		const request = {transactionIds: [ids.picked], category: 'TRAVEL' as const};
		const body = {...request, followUps: await previewedBulkFollowUps(agent, request), saveId: randomUUID()};

		const saved = await correct(agent, 'bulk-category', body).expect(200);
		const again = await correct(agent, 'bulk-category', body).expect(200);

		expect(await inTravel()).toBe(FOLLOW_UPS_CHANGED_AT_ONCE + 1);
		expect(again.body).toEqual(saved.body);
		await agent
			.post(undoPath(again.body.undoId))
			.expect(200, {restored: FOLLOW_UPS_CHANGED_AT_ONCE + 1, skipped: 0});
		expect(await inTravel()).toBe(0);
	});

	const UNCATEGORIZED = {filter: {uncategorized: true}, category: 'TRAVEL'};

	it('answers as the first save when that one took its rows out of the filter', async () => {
		const {agent} = await model.seed({
			cafe: failedRow('2026-09-10', '-10.00'),
			shop: answeredRow('2026-09-09', '-11.00'),
		});
		const body = {...UNCATEGORIZED, saveId: randomUUID()};
		const saved = await correct(agent, 'bulk-category', body).expect(200);
		expect(saved.body).toMatchObject({updated: 1, undoId: expect.any(String)});

		await correct(agent, 'bulk-category', body).expect(200, saved.body);
	});

	it('answers as the first save when that one lands while the second is choosing its rows', async () => {
		const {agent, ids} = await model.seed({cafe: failedRow('2026-09-10', '-10.00')});
		const body = {...UNCATEGORIZED, saveId: randomUUID()};
		const dataSource = getApp().get(DataSource);
		const releaseRow = await holdRow(dataSource, 'bank_transactions', ids.cafe);
		const reads = dataSource.createQueryRunner();
		await reads.startTransaction();
		try {
			const first = correct(agent, 'bulk-category', body).then((response) => response);
			await waitForLocks(dataSource, 1);
			const readsHeld = reads.query('LOCK TABLE "bank_transactions" IN ACCESS EXCLUSIVE MODE');
			await waitForLocks(dataSource, 2);
			const second = correct(agent, 'bulk-category', body).then((response) => response);
			await waitForLocks(dataSource, 3);
			await releaseRow();
			const saved = await first;
			await readsHeld;
			await reads.commitTransaction();

			expect(saved.body).toMatchObject({updated: 1, undoId: expect.any(String)});
			expect(await second).toMatchObject({status: 200, body: saved.body});
		} finally {
			await releaseRow();
			if (reads.isTransactionActive) await reads.rollbackTransaction();
			await reads.release();
		}
	});

	it('keeps the undo of the row a failed follow-up belongs to when the save is sent again', async () => {
		const {agent, ids, stored} = await model.seed({
			corrected: chosenRow('2026-09-10', '-10.00', 'TRAVEL'),
			follower: answeredRow('2026-09-09', '-11.00'),
		});
		const before = await stored();
		const {retry} = await refuseFollowUpOf(ids.follower);
		const send = () =>
			correct(agent, `${ids.corrected}/category`, {
				category: 'HEALTH',
				followUps: followUps('HEALTH', ids.follower),
				saveId,
			}).expect(200);
		const saveId = randomUUID();
		const saved = await send();
		const again = await send();
		expect(again.body).toEqual(saved.body);
		expect(saved.body.updated).toBe(1);

		await retry();
		expect((await send()).body).toEqual({...saved.body, updated: 2});
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
		expect(await stored()).toEqual(before);
	});

	it('keeps the undo of a row the model could not check again when the save is sent again', async () => {
		const {agent, ids, read, stored} = await model.seed({
			corrected: chosenRow('2026-09-10', '-10.00', 'HEALTH'),
			follower: followingRow('2026-09-09', '-11.00', 'HEALTH'),
		});
		const before = await stored();
		model.categorize.mockRejectedValueOnce(new Error('Example failure'));
		const body = {category: 'NEEDS_REVIEW', followUps: followUps(null, ids.follower), saveId: randomUUID()};
		const saved = await correct(agent, `${ids.corrected}/category`, body).expect(200);
		await waitForIdleQueue(BANK_TRANSACTION_CATEGORIZATION_QUEUE);
		expect((await read('follower')).categoryStatus).toBe('FAILED');

		const again = await correct(agent, `${ids.corrected}/category`, body).expect(200);

		expect(again.body).toEqual(saved.body);
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
		expect(await stored()).toEqual(before);
	});

	it('remembers a save that changed nothing, which takes no other change’s undo', async () => {
		const {agent, ids, read} = await model.seed({
			shop: chosenRow('2026-09-10', '-10.00', 'HEALTH'),
			cafe: answeredRow('2026-09-09', '-11.00'),
		});
		const path = `${ids.shop}/category`;
		const body = {category: 'HEALTH', saveId: randomUUID()};
		const earlier = await correct(agent, `${ids.cafe}/category`, {category: 'TRAVEL'}).expect(200);

		const unchanged = await correct(agent, path, body).expect(200);
		expect(unchanged.body).toMatchObject({updated: 0, category: 'HEALTH'});
		expect(unchanged.body).not.toHaveProperty('undoId');
		expect(unchanged.body).not.toHaveProperty('undoableUntil');
		await correct(agent, path, body).expect(200, unchanged.body);
		await agent.post(undoPath(earlier.body.undoId)).expect(200, {restored: 1, skipped: 0});

		await correct(agent, path, {category: 'TRAVEL'}).expect(200);
		const again = await correct(agent, path, body).expect(200);
		expect(again.body).toMatchObject({updated: 0, category: 'TRAVEL'});
		expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	describe('once the first save', () => {
		const minutesLater = (minutes: number) => {
			const now = jest.spyOn(getApp().get(Clock), 'now');
			now.mockReturnValue(new Date(Date.now() + minutes * 60_000));
			return () => now.mockRestore();
		};

		it.each([
			{
				ended: 'was undone',
				category: 'SHOPPING',
				end: async (agent: TestAgent, _id: string, undoId: string) => {
					await agent.post(undoPath(undoId)).expect(200);
				},
			},
			{
				ended: 'was replaced',
				category: 'HEALTH',
				end: async (agent: TestAgent, id: string) => {
					await correct(agent, `${id}/category`, {category: 'HEALTH'}).expect(200);
				},
			},
			{
				ended: 'is past its hour',
				category: 'TRAVEL',
				end: async () => {
					const restoreClock = minutesLater(61);
					await deleteOldCorrections();
					return restoreClock;
				},
			},
		])('$ended, answers without an undo and with the row as it is now', async ({category, end}) => {
			const {agent, ids} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
			const body = {category: 'TRAVEL', saveId: randomUUID()};
			const {body: saved} = await correct(agent, `${ids.shop}/category`, body).expect(200);
			const cleanUp = await end(agent, ids.shop, saved.undoId);
			try {
				const again = await correct(agent, `${ids.shop}/category`, body).expect(200);

				expect(again.body).toMatchObject({id: ids.shop, category, updated: 1});
				expect(again.body).not.toHaveProperty('undoId');
				expect(again.body).not.toHaveProperty('undoableUntil');
				expect(await storedRow(ids.shop)).toMatchObject({category});
			} finally {
				cleanUp?.();
			}
		});
	});

	it.each(CORRECTIONS)(
		'refuses $correction sent again from another account as any row that is not its own, and lets that account use the same id',
		async ({updated, request}) => {
			const owner = await seedTagged();
			const other = await seedTagged();
			const {path, body} = request({...owner, tagId: other.tagId});
			const saveId = randomUUID();
			await correct(owner.agent, path, {...request(owner).body, saveId}).expect(200);
			const before = {owner: await owner.rows(), other: await other.rows()};

			for (const id of [saveId, randomUUID()])
				await correct(other.agent, path, {...body, saveId: id}).expect(
					404,
					refusal(404, 'transaction_not_found'),
				);
			expect({owner: await owner.rows(), other: await other.rows()}).toEqual(before);

			const own = request(other);
			const saved = await correct(other.agent, own.path, {...own.body, saveId}).expect(200);
			expect(saved.body).toMatchObject({updated, undoId: expect.any(String)});
			expect(await owner.rows()).toEqual(before.owner);
		},
	);
});
