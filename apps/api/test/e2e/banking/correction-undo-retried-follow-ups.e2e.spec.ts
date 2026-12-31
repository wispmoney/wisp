import {Logger} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';
import {APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB} from '@modules/banking/categorization/categorization-queue.constants';

import {enableAiCategorizationE2e, getApp} from '../../setup/e2e.setup';
import {bankingRepositories} from '../../utils/banking-repositories';
import {
	EXAMPLE_SHOP,
	answeredRow,
	chosenRow,
	deleteOldCorrections,
	mockCategorizationModel,
	recordedCorrection,
	refuseFollowUpOf,
	repairFollowUps,
	undoPath,
} from '../../utils/correction-undo-utils';
import {followUps} from '../../utils/follow-ups';
import {listenOnLoopback} from '../../utils/http-server';
import {createOwner} from '../../utils/owner';
import {failRedisWrites} from '../../utils/redis-hold';
import {refusal} from '../../utils/refusal';
import {holdSyncLease} from '../../utils/sync-lease';
import {holdRow, waitForLocks} from '../../utils/wait-utils';

enableAiCategorizationE2e();

describe('Undo a correction whose follow-up is retried', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	beforeAll(listenOnLoopback);

	afterEach(repairFollowUps);

	afterAll(() => jest.restoreAllMocks());

	it.each([
		{when: 'with the save', retried: false},
		{when: 'on a retry', retried: true},
	])('gives a follow-up the category the preview offered $when, and takes it back', async ({retried}) => {
		const {agent, ids, read, stored} = await model.seed({
			corrected: chosenRow('2026-09-10', '-10.00', 'TRAVEL'),
			remainingChoice: chosenRow('2026-09-09', '-11.00', 'HEALTH'),
			follower: answeredRow('2026-09-08', '-12.00'),
			notSelected: answeredRow('2026-09-07', '-13.00'),
		});
		const before = await stored();
		const path = `/bank-transactions/${ids.corrected}`;
		const preview = await agent.get(`${path}/category-impact?category=NEEDS_REVIEW`).expect(200);
		expect(preview.body).toMatchObject({action: 'APPLY', category: 'HEALTH'});
		const fault = retried ? await refuseFollowUpOf(ids.follower) : null;

		const saved = await agent
			.patch(`${path}/category`)
			.send({category: 'NEEDS_REVIEW', followUps: followUps('HEALTH', ids.follower)})
			.expect(200);
		expect(isDeepStrictEqual(await read('follower'), before.follower)).toBe(retried);
		await fault?.retry();

		expect(await read('corrected')).toMatchObject({category: 'NEEDS_REVIEW', categorySource: 'MANUAL'});
		expect(await read('follower')).toMatchObject({category: 'HEALTH', categorySource: 'HISTORY'});
		expect(await read('notSelected')).toEqual(before.notSelected);
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});
		expect(await stored()).toEqual(before);
	});

	const seedFollowUp = () =>
		model.seed({
			corrected: chosenRow('2026-09-10', '-10.00', 'TRAVEL'),
			follower: answeredRow('2026-09-09', '-11.00'),
			shop: answeredRow('2026-09-08', '-12.00', EXAMPLE_SHOP),
		});

	it.each([
		{problem: 'refuses', answers: true, reason: 'Error'},
		{problem: 'does not answer', answers: false, reason: 'EnqueueTimeout'},
	])('saves a correction whose follow-up fails while Redis $problem its retry', async ({answers, reason}) => {
		const {agent, ids, read, stored} = await seedFollowUp();
		const before = await stored();
		await refuseFollowUpOf(ids.follower);
		const warn = jest.spyOn(Logger.prototype, 'warn');
		const fault = failRedisWrites((written) => written.includes(APPLY_MANUAL_CATEGORY_TO_MERCHANT_JOB), {answers});

		try {
			await agent
				.patch(`/bank-transactions/${ids.corrected}/category`)
				.send({category: 'HEALTH', followUps: followUps('HEALTH', ids.follower)})
				.expect(200);
			expect(warn).toHaveBeenCalledWith(`Manual category follow-up enqueue failed: ${reason}`);
		} finally {
			fault.restore();
			warn.mockRestore();
		}

		expect(await read('corrected')).toMatchObject({category: 'HEALTH', categorySource: 'MANUAL'});
		expect(await read('follower')).toEqual(before.follower);
	});

	it('takes back a retried follow-up of a save that changed nothing itself', async () => {
		const {agent, ids, read, stored} = await seedFollowUp();
		const before = await stored();
		const {retry} = await refuseFollowUpOf(ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower)})
			.expect(200);
		expect(saved.body).toMatchObject({category: 'TRAVEL', undoId: expect.any(String)});
		await retry();
		expect(await read('follower')).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

		expect(await stored()).toEqual(before);
	});

	it.each([
		{gone: 'undone', hoursLater: 0, recorded: {rows: 0, correction: null}},
		{gone: 'undone and cleaned up', hoursLater: 26, recorded: undefined},
	])('changes nothing on a retry once the correction is $gone', async ({hoursLater, recorded}) => {
		const {agent, ids, stored} = await seedFollowUp();
		const before = await stored();
		const {refusedJob, retry} = await refuseFollowUpOf(ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower)})
			.expect(200);
		await refusedJob();
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 0, skipped: 0});
		const now = jest.spyOn(getApp().get(Clock), 'now');
		try {
			now.mockReturnValue(new Date(Date.now() + hoursLater * 60 * 60_000));
			await deleteOldCorrections();
			expect(await recordedCorrection(saved.body.undoId)).toEqual(recorded);
			await retry();
		} finally {
			now.mockRestore();
		}

		expect(await stored()).toEqual(before);
	});

	it.each([
		{
			result: 'applies a retried follow-up, unrecorded, once its correction is past its hour',
			newer: null,
			follower: {category: 'TRAVEL', categorySource: 'HISTORY'},
		},
		{
			result: 'leaves a retried follow-up as it is once a newer choice, past its hour, would give it another category',
			newer: 'HEALTH',
			follower: {category: 'SHOPPING', categorySource: 'AI'},
		},
	])('$result', async ({newer, follower}) => {
		const {agent, ids, read} = await seedFollowUp();
		const {refusedJob, retry} = await refuseFollowUpOf(ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${ids.corrected}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower)})
			.expect(200);
		await refusedJob();
		if (newer)
			await agent.patch(`/bank-transactions/${ids.corrected}/category`).send({category: newer}).expect(200);
		const now = jest.spyOn(getApp().get(Clock), 'now');
		try {
			now.mockReturnValue(new Date(Date.now() + 61 * 60_000));
			await retry();
		} finally {
			now.mockRestore();
		}

		expect(await read('follower')).toMatchObject(follower);
		expect(await recordedCorrection(saved.body.undoId)).toMatchObject({rows: 0});
	});

	it.each([
		{
			newer: 'the same merchant',
			row: 'corrected' as const,
			follower: {category: 'SHOPPING', categorySource: 'AI'},
			leftAsIs: 1,
		},
		{
			newer: 'another merchant',
			row: 'shop' as const,
			follower: {category: 'TRAVEL', categorySource: 'HISTORY'},
			leftAsIs: undefined,
		},
	])(
		'keeps a newer correction of $newer whole when an older follow-up is retried',
		async ({row, follower, leftAsIs}) => {
			const {agent, ids, read, stored} = await seedFollowUp();
			const before = await stored();
			const {refusedJob, retry} = await refuseFollowUpOf(ids.follower);
			const body = {category: 'TRAVEL', followUps: followUps('TRAVEL', ids.follower), saveId: randomUUID()};
			const sendOlder = () => agent.patch(`/bank-transactions/${ids.corrected}/category`).send(body).expect(200);
			await sendOlder();
			await refusedJob();
			const newer = await agent
				.patch(`/bank-transactions/${ids[row]}/category`)
				.send({category: 'HEALTH'})
				.expect(200);
			await retry();
			expect(await read('follower')).toMatchObject(follower);
			expect((await sendOlder()).body.leftAsIs).toBe(leftAsIs);

			await agent.post(undoPath(newer.body.undoId)).expect(200, {restored: 1, skipped: 0});

			expect(await read(row)).toEqual(before[row]);
			expect(await read('follower')).toMatchObject(follower);
		},
	);

	async function ownerWithTwoBanks() {
		const owner = await createOwner();
		const main = await model.seed({corrected: answeredRow('2026-09-10', '-10.00')}, owner);
		const other = await model.seed({follower: answeredRow('2026-09-09', '-11.00')}, owner);
		return {owner, agent: owner.agent, main, other, dataSource: getApp().get(DataSource)};
	}

	it('holds the sync lease of every bank it restores, at a bank where a retry recorded a row while it waited', async () => {
		const {owner, agent, main, other, dataSource} = await ownerWithTwoBanks();
		const before = {...(await main.stored()), ...(await other.stored())};
		const {refusedJob, startRetry} = await refuseFollowUpOf(other.ids.follower);
		const saved = await agent
			.patch(`/bank-transactions/${main.ids.corrected}/category`)
			.send({category: 'TRAVEL', followUps: followUps('TRAVEL', other.ids.follower)})
			.expect(200);
		await refusedJob();
		const endSync = await holdSyncLease(other.connectionId);
		const releaseOwner = await holdRow(dataSource, 'accounts', owner.id);
		try {
			await startRetry();
			await waitForLocks(dataSource, 1);
			const undo = agent.post(undoPath(saved.body.undoId)).then((response) => response);
			await waitForLocks(dataSource, 2);
			await releaseOwner();

			expect((await undo).body).toEqual(refusal(409, 'sync_running'));
			expect(await main.read('corrected')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
			expect(await other.read('follower')).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});
		} finally {
			await releaseOwner();
			await endSync();
		}

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 2, skipped: 0});

		expect({...(await main.stored()), ...(await other.stored())}).toEqual(before);
	});

	it('holds the sync lease of every bank it restores, at a bank where a join moved the row while it waited', async () => {
		const {owner, agent, main, other, dataSource} = await ownerWithTwoBanks();
		const before = await main.read('corrected');
		const saved = await agent
			.patch(`/bank-transactions/${main.ids.corrected}/category`)
			.send({category: 'TRAVEL'})
			.expect(200);
		const endSync = await holdSyncLease(other.connectionId);
		const releaseOwner = await holdRow(dataSource, 'accounts', owner.id);
		try {
			const undo = agent.post(undoPath(saved.body.undoId)).then((response) => response);
			await waitForLocks(dataSource, 1);
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a join needs the lease held here, so the move it makes is written directly.
			await bankingRepositories().transactionRows.update(main.ids.corrected, {
				bankAccountId: other.bankAccountId,
			});
			await releaseOwner();

			expect((await undo).body).toEqual(refusal(409, 'sync_running'));
			expect(await main.read('corrected')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
		} finally {
			await releaseOwner();
			await endSync();
		}

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});

		expect(await main.read('corrected')).toEqual({...before, bankAccountId: other.bankAccountId});
	});
});
