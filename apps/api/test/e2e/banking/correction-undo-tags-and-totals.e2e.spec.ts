import {enableAiCategorizationE2e} from '../../setup/e2e.setup';
import {answeredRow, mockCategorizationModel, recordedCorrection, undoPath} from '../../utils/correction-undo-utils';
import {deleteStoredRow} from '../../utils/named-rows';

enableAiCategorizationE2e();

describe('Undo a bulk tag or leaving out of totals', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	afterAll(() => jest.restoreAllMocks());

	it('takes a tag back only from the rows the bulk tag added it to', async () => {
		const {agent, ids} = await model.seed({
			tagged: answeredRow('2026-09-10', '-10.00'),
			carriedAlready: answeredRow('2026-09-09', '-11.00'),
			takenOffSince: answeredRow('2026-09-08', '-12.00'),
			deletedSince: answeredRow('2026-09-07', '-13.00'),
			addedAgainSince: answeredRow('2026-09-06', '-14.00'),
		});
		const {body: tag} = await agent.post('/tags').send({name: 'Example trip'}).expect(201);
		const {body: other} = await agent.post('/tags').send({name: 'Example work'}).expect(201);
		const setTags = (id: string, tagIds: string[]) =>
			agent.put(`/bank-transactions/${id}/tags`).send({tagIds}).expect(200);
		const tagsOf = async (id: string) => (await agent.get(`/bank-transactions/${id}`).expect(200)).body.tags;
		await setTags(ids.carriedAlready, [tag.id]);
		await setTags(ids.tagged, [other.id]);

		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({filter: {date: {from: '2026-09-01', to: '2026-09-30'}}, tagId: tag.id})
			.expect(200);
		await setTags(ids.takenOffSince, []);
		await setTags(ids.addedAgainSince, []);
		await setTags(ids.addedAgainSince, [tag.id]);
		await setTags(ids.tagged, [other.id, tag.id]);
		await deleteStoredRow(ids.deletedSince);
		expect(await recordedCorrection(saved.body.undoId)).toMatchObject({rows: 1});

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 3});

		expect(await tagsOf(ids.tagged)).toEqual([expect.objectContaining({id: other.id})]);
		expect(await tagsOf(ids.addedAgainSince)).toEqual([expect.objectContaining({id: tag.id})]);
		expect(await tagsOf(ids.takenOffSince)).toEqual([]);
		expect(await tagsOf(ids.carriedAlready)).toEqual([expect.objectContaining({id: tag.id})]);
	});

	it('leaves a row whose own tag was merged into the bulk tag since alone', async () => {
		const {agent, ids} = await model.seed({
			tagged: answeredRow('2026-09-10', '-10.00'),
			merged: answeredRow('2026-09-09', '-11.00'),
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
		const {agent, ids} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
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
			const {agent, ids, read} = await model.seed({
				changed: answeredRow('2026-09-10', '-10.00', {leftOutOfTotals: !leftOutOfTotals}),
				soAlready: answeredRow('2026-09-09', '-11.00', {leftOutOfTotals}),
				changedBackSince: answeredRow('2026-09-08', '-12.00', {leftOutOfTotals: !leftOutOfTotals}),
				changedTwiceSince: answeredRow('2026-09-07', '-13.00', {leftOutOfTotals: !leftOutOfTotals}),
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
});
