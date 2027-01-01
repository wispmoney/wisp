import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';

import {enableAiCategorizationE2e, getApp} from '../../setup/e2e.setup';
import {categorizeJob, withoutSending} from '../../utils/ai-categorization';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {
	EXAMPLE_CAFE,
	EXAMPLE_SHOP,
	answeredRow,
	chosenRow,
	deleteOldCorrections,
	failedRow,
	followingRow,
	mockCategorizationModel,
	recordedCorrection,
	undoPath,
} from '../../utils/correction-undo-utils';
import {followUps, previewedBulkFollowUps} from '../../utils/follow-ups';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob} from '../../utils/job-utils';
import {deleteStoredRow, storeNamedRows} from '../../utils/named-rows';
import {storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {waitFor} from '../../utils/wait-utils';

enableAiCategorizationE2e();

const SAVINGS_IBAN = 'DE89370400440532013000';

describe('Undo a category correction', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	beforeAll(listenOnLoopback);

	afterEach(() => model.finishCalls());

	afterAll(() => jest.restoreAllMocks());

	it('takes back a category with the rows that followed it, and sends the model no hint of what the owner chose', async () => {
		const {agent, ids, stored} = await model.seed({
			corrected: answeredRow('2026-09-10', '-10.00'),
			follower: answeredRow('2026-09-09', '-11.00', {category: 'GROCERIES'}),
			uncategorized: failedRow('2026-09-08', '-12.00'),
			notSelected: answeredRow('2026-09-07', '-13.00'),
		});
		const before = await stored();

		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower, ids.uncategorized)})
			.expect(200);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 3, skipped: 0});

		expect(await stored()).toEqual(before);
		const next = await withoutSending(() =>
			storeNamedRows(agent, {payment: {amount: '-14.00', bookingDate: '2026-09-12', ...EXAMPLE_CAFE}}),
		);
		model.categorize.mockClear();
		await runJob(categorizeJob([next.ids.payment]));
		expect(model.categorize.mock.calls.flatMap(([inputs]) => inputs)).toEqual([
			expect.objectContaining({correlationId: next.ids.payment}),
		]);
		expect(model.categorize.mock.calls[0][0][0]).not.toHaveProperty('previousManualCategories');
	});

	it('takes back a bulk category on every row the filter matched, its follow-ups and the rows the model answered since', async () => {
		const {agent, read, stored} = await model.seed({
			cafe: answeredRow('2026-09-10', '-10.00'),
			uncategorized: failedRow('2026-09-09', '-11.00'),
			shop: answeredRow('2026-09-08', '-12.00', EXAMPLE_SHOP),
			chosen: chosenRow('2026-09-07', '-13.00', 'HEALTH'),
			shopFollower: answeredRow('2026-08-08', '-14.00', EXAMPLE_SHOP),
			cafeChoice: chosenRow('2026-08-07', '-15.00', 'HEALTH'),
			cafeFromHistory: followingRow('2026-08-06', '-16.00', 'HEALTH'),
		});
		const before = await stored();

		const request = {filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, category: 'TRAVEL' as const};
		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({...request, followUps: await previewedBulkFollowUps(agent, request)})
			.expect(200);

		await waitFor(
			() => read('cafeFromHistory'),
			(row) => row.categoryStatus === 'COMPLETED' && row.categorySource === 'AI',
		);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 6, skipped: 0});

		expect(await stored()).toEqual(before);
	});

	it('leaves rows recognized as an own transfer or deleted since alone', async () => {
		const {agent, ids, read} = await model.seed({
			kept: answeredRow('2026-09-10', '-10.00'),
			ownTransfer: answeredRow('2026-09-09', '-11.00', {counterpartyIban: SAVINGS_IBAN}),
			deleted: answeredRow('2026-09-08', '-12.00'),
		});
		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({transactionIds: Object.values(ids), category: 'TRAVEL'})
			.expect(200);
		await storeBankData(agent, {
			accounts: [{iban: SAVINGS_IBAN, transactions: [bankRow('2026-09-09', '11.00')]}],
		});
		expect((await read('ownTransfer')).ownTransferEvidence).toBe('IBAN');
		await deleteStoredRow(ids.deleted);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 2});

		expect(await read('kept')).toMatchObject({category: 'SHOPPING', categorySource: 'AI'});
		expect(await read('ownTransfer')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	it.each([
		{how: 'applied to', category: 'TRAVEL' as const, previewed: 'TRAVEL' as const},
		{how: 'sent back to the model', category: 'NEEDS_REVIEW' as const, previewed: null},
	])(
		'leaves a row the category was $how alone once it carries a choice moved there since',
		async ({category, previewed}) => {
			const {agent, ids, read} = await model.seed({
				corrected: chosenRow('2026-09-10', '-10.00', 'HEALTH'),
				follower: followingRow('2026-09-09', '-11.00', 'HEALTH'),
			});
			const saved = await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category, followUps: followUps(previewed, ids.follower)})
				.expect(200);

			await waitFor(
				() => read('follower'),
				(row) => row.categoryStatus === 'COMPLETED',
			);
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a sync that replaces a row moves its choice this way, and no route can give the same row one without editing it.
			await bankingRepositories().transactionRows.update(ids.follower, {
				category: 'GIFTS_AND_DONATIONS',
				categorySource: 'MANUAL',
			});

			await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 1});

			expect(await read('corrected')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});
			expect(await read('follower')).toMatchObject({category: 'GIFTS_AND_DONATIONS', categorySource: 'MANUAL'});
		},
	);

	it('writes no row when the same category is saved again, and counts none as changed', async () => {
		const {agent, ids, stored} = await model.seed({
			chosen: chosenRow('2026-09-10', '-10.00', 'HEALTH'),
			otherChoice: chosenRow('2026-09-09', '-11.00', 'TRAVEL'),
			waiting: followingRow('2026-09-08', '-12.00', 'HEALTH', {categoryStatus: 'PENDING'}),
		});
		const answer = model.pauseCallFor(ids.waiting, 'GROCERIES');
		const {waiting: _, ...before} = await stored();

		const one = await agent
			.patch(`/bank-transactions/${ids.chosen}/category`)
			.send({category: 'HEALTH'})
			.expect(200);
		expect(one.body).toMatchObject({id: ids.chosen, category: 'HEALTH', categorySource: 'MANUAL', updated: 0});
		expect(one.body).not.toHaveProperty('undoId');
		await agent
			.patch('/bank-transactions/bulk-category')
			.send({transactionIds: [ids.chosen], category: 'HEALTH', followUps: followUps(null, ids.waiting)})
			.expect(200, {updated: 0});

		await answer.calling;
		expect(await stored()).toMatchObject(before);
	});

	it('answers a second undo as the first and leaves what the owner did since', async () => {
		const {agent, ids, read} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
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
		const another = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const anotherUndo = (
			await another.agent
				.patch(`/bank-transactions/${another.ids.shop}/category`)
				.send({category: 'TRAVEL'})
				.expect(200)
		).body.undoId;
		const {agent, ids, read} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const correct = async (category: string) =>
			(await agent.patch(`/bank-transactions/${ids.shop}/category`).send({category}).expect(200)).body.undoId;
		const first = await correct('TRAVEL');
		const second = await correct('HEALTH');
		expect(await correct('HEALTH')).toBeUndefined();

		expect(await recordedCorrection(first)).toEqual({rows: 0, correction: null});
		const refused = await agent.post(undoPath(first)).expect(410);
		expect(refused.body).toEqual({
			statusCode: 410,
			code: 'undo_replaced',
			message: "You've made another change since, so this one can't be undone.",
		});
		expect(await read('shop')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});

		await agent.post(undoPath(second)).expect(200, {restored: 1, skipped: 0});
		expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
		expect(await recordedCorrection(second)).toEqual({rows: 0, correction: null});
		expect(await recordedCorrection(anotherUndo)).toEqual({rows: 1, correction: {kind: 'CATEGORY'}});
		await correct('HEALTH');
		await correct('TRAVEL');
		await agent.post(undoPath(first)).expect(410);
		expect(await read('shop')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
	});

	it('leaves one of two simultaneous corrections to undo', async () => {
		const {agent, ids} = await model.seed({
			shop: answeredRow('2026-09-10', '-10.00'),
			cafe: answeredRow('2026-09-09', '-11.00'),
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
		const {agent, ids, read} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const correct = async (category: string) =>
			(await agent.patch(`/bank-transactions/${ids.shop}/category`).send({category}).expect(200)).body.undoId;
		const minutesLater = (minutes: number) => new Date(Date.now() + minutes * 60_000);
		const now = jest.spyOn(getApp().get(Clock), 'now');
		try {
			const inTime = await correct('TRAVEL');
			now.mockReturnValue(minutesLater(59));
			await deleteOldCorrections();
			expect(await recordedCorrection(inTime)).toEqual({rows: 1, correction: {kind: 'CATEGORY'}});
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

			await deleteOldCorrections();
			expect(await recordedCorrection(late)).toEqual({rows: 0, correction: null});
			await agent.post(undoPath(late)).expect(410);
			now.mockReturnValue(minutesLater(26 * 60));
			await deleteOldCorrections();
			await agent.post(undoPath(late)).expect(404, refusal(404, 'change_not_found'));
		} finally {
			now.mockRestore();
		}
	});

	it('deletes the undo records with the account', async () => {
		const {agent, credentials, ids} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const {body: saved} = await agent
			.patch(`/bank-transactions/${ids.shop}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		expect(await recordedCorrection(saved.undoId)).toMatchObject({rows: 1});

		await agent.delete('/accounts/me').send({password: credentials.password}).expect(204);

		expect(await recordedCorrection(saved.undoId)).toBeUndefined();
		expect(
			await getApp()
				.get(DataSource)
				.query(`SELECT 1 FROM "correction_undo_rows" WHERE "undoId" = $1`, [saved.undoId]),
		).toEqual([]);
	});
});
