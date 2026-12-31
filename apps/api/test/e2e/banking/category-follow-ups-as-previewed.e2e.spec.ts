import {randomUUID} from 'node:crypto';

import {enableAiCategorizationE2e} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {
	EXAMPLE_SHOP,
	answeredRow,
	chosenRow,
	followingRow,
	mockCategorizationModel,
	undoPath,
} from '../../utils/correction-undo-utils';
import {followUps, previewedBulkFollowUps} from '../../utils/follow-ups';
import {listenOnLoopback} from '../../utils/http-server';
import {storeNamedRows, storedRow} from '../../utils/named-rows';

enableAiCategorizationE2e();

describe('A category save after the choices changed since its preview', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	beforeAll(listenOnLoopback);

	afterAll(() => jest.restoreAllMocks());

	it.each([
		{holding: 'its old category', chosenElsewhere: {otherChoice: 'TRAVEL'}},
		{holding: 'the previewed category by hand', chosenElsewhere: {otherChoice: 'TRAVEL', follower: 'HEALTH'}},
	] as const)(
		'leaves a similar transaction holding $holding as it is when its plan changed, and says so',
		async ({chosenElsewhere}) => {
			const {agent, ids, read, stored} = await model.seed({
				corrected: chosenRow('2026-09-10', '-10.00', 'TRAVEL'),
				otherChoice: chosenRow('2026-09-09', '-11.00', 'HEALTH'),
				follower: answeredRow('2026-09-08', '-12.00'),
			});
			const path = `/bank-transactions/${ids.corrected}`;
			const preview = await agent.get(`${path}/category-impact?category=NEEDS_REVIEW`).expect(200);
			expect(preview.body).toMatchObject({action: 'APPLY', category: 'HEALTH', total: 1});
			for (const [name, category] of Object.entries(chosenElsewhere))
				await agent
					.patch(`/bank-transactions/${ids[name as keyof typeof ids]}/category`)
					.send({category})
					.expect(200);
			const before = await stored();
			const body = {category: 'NEEDS_REVIEW', followUps: followUps('HEALTH', ids.follower), saveId: randomUUID()};

			const saved = await agent.patch(`${path}/category`).send(body).expect(200);

			expect(await read('corrected')).toMatchObject({category: 'NEEDS_REVIEW', categorySource: 'MANUAL'});
			expect(await read('follower')).toEqual(before.follower);
			expect(saved.body).toMatchObject({updated: 1, leftAsIs: 1});
			await agent.patch(`${path}/category`).send(body).expect(200, saved.body);
		},
	);

	it('changes only the listed transactions of a bulk change whose plan still holds, and counts the rest', async () => {
		const {agent, ids, read, stored} = await model.seed({
			cafe: answeredRow('2026-09-10', '-10.00'),
			otherCafe: answeredRow('2026-09-09', '-11.00'),
			cafeFollower: followingRow('2026-09-08', '-12.00', 'SHOPPING'),
			shop: answeredRow('2026-09-07', '-13.00', EXAMPLE_SHOP),
			shopFollower: answeredRow('2026-09-06', '-14.00', EXAMPLE_SHOP),
		});
		const selection = {transactionIds: [ids.cafe, ids.shop], category: 'TRAVEL' as const};
		const previewed = await previewedBulkFollowUps(agent, selection);
		expect(previewed).toHaveLength(3);
		await agent.patch(`/bank-transactions/${ids.otherCafe}/category`).send({category: 'HEALTH'}).expect(200);
		const {ids: added} = await storeNamedRows(agent, {
			shop: bankRow('2026-09-05', '-15.00', EXAMPLE_SHOP),
		});
		const before = {...(await stored()), added: await storedRow(added.shop)};

		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({...selection, followUps: previewed, saveId: randomUUID()})
			.expect(200);

		expect(await read('cafeFollower')).toEqual(before.cafeFollower);
		expect(await storedRow(added.shop)).toEqual(before.added);
		expect(await read('shopFollower')).toMatchObject({category: 'TRAVEL', categorySource: 'HISTORY'});
		expect(saved.body).toMatchObject({updated: 3, leftAsIs: 2});
		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 3, skipped: 0});
	});

	it('leaves a listed transaction that has since come to match the filter of a bulk change as it is', async () => {
		const {agent, ids, read, stored} = await model.seed({
			matching: chosenRow('2026-09-10', '-10.00', 'GROCERIES'),
			otherChoice: chosenRow('2026-09-09', '-11.00', 'HEALTH'),
			follower: followingRow('2026-09-08', '-12.00', 'SHOPPING'),
		});
		const selection = {filter: {categories: ['GROCERIES' as const]}, category: 'TRAVEL' as const};
		const previewed = await previewedBulkFollowUps(agent, selection);
		expect(previewed).toEqual([{transactionId: ids.follower, category: null}]);
		await agent.patch(`/bank-transactions/${ids.follower}/category`).send({category: 'GROCERIES'}).expect(200);
		const before = await stored();

		const saved = await agent
			.patch('/bank-transactions/bulk-category')
			.send({...selection, followUps: previewed, saveId: randomUUID()})
			.expect(200);

		expect(await read('matching')).toMatchObject({category: 'TRAVEL', categorySource: 'MANUAL'});
		expect(await read('follower')).toEqual(before.follower);
		expect(saved.body).toMatchObject({updated: 1, leftAsIs: 1});
	});
});
