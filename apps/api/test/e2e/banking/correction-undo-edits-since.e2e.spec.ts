import {enableAiCategorizationE2e} from '../../setup/e2e.setup';
import {HOLDER, TO_OWN_ACCOUNT, bankRow} from '../../utils/bank-rows';
import {answeredRow, mockCategorizationModel, undoPath} from '../../utils/correction-undo-utils';
import {storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';

enableAiCategorizationE2e();

describe('Undo a correction after the owner edited its rows', () => {
	jest.setTimeout(30_000);

	const model = mockCategorizationModel();

	afterAll(() => jest.restoreAllMocks());

	it.each([
		{edit: 'leaving it out of totals', correction: 'category', kept: {category: 'TRAVEL'}},
		{edit: 'a note', correction: 'category', kept: {category: 'TRAVEL'}},
		{edit: 'deleting its tag', correction: 'category', kept: {category: 'TRAVEL'}},
		{edit: 'a tag', correction: 'left-out', kept: {leftOutOfTotals: true}},
		{edit: 'merging its tag', correction: 'left-out', kept: {leftOutOfTotals: true}},
		{
			edit: 'marking it an own transfer',
			correction: 'tag',
			kept: {tags: expect.arrayContaining([expect.objectContaining({name: 'Example trip'})])},
		},
	] as const)('leaves a row alone after $edit since a $correction correction', async ({edit, correction, kept}) => {
		const {agent, ids} = await model.seed({
			edited: answeredRow('2026-09-10', '-10.00'),
			untouched: answeredRow('2026-09-09', '-11.00'),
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
		await edits[edit]();

		await agent.post(undoPath(saved.undoId)).expect(200, {restored: 1, skipped: 1});

		const {body: edited} = await agent.get(path).expect(200);
		expect(edited).toMatchObject(kept);
	});

	it('keeps a row in the correction when the owner saves its own-transfer choice unchanged', async () => {
		const {agent, ids} = await model.seed({shop: answeredRow('2026-09-10', '-10.00')});
		const saved = await agent
			.patch('/bank-transactions/bulk-left-out-of-totals')
			.send({transactionIds: [ids.shop], leftOutOfTotals: true})
			.expect(200);
		await agent.patch(`/bank-transactions/${ids.shop}/own-transfer`).send({override: 'UNMARKED'}).expect(200);

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 1, skipped: 0});
	});

	it('leaves both legs of an own transfer alone after the owner unmarked one of them', async () => {
		const {agent} = await createOwner();
		const {bankAccounts} = await storeBankData(agent, {
			accounts: [
				{
					name: HOLDER,
					transactions: [
						bankRow('2026-08-12', '-75.00', {
							...TO_OWN_ACCOUNT,
							description: `SEPA Overboeking Naam: ${HOLDER} Omschrijving: Savings`,
						}),
					],
				},
				{
					name: HOLDER,
					transactions: [
						bankRow('2026-08-13', '75.00', {category: null, description: `Payment from ${HOLDER}`}),
					],
				},
			],
		});
		const [outgoing, incoming] = bankAccounts.map(({transactionIds}) => transactionIds[0]);
		const counterpartOfIncoming = async () => (await storedRow(incoming)).ownTransferCounterpartId;
		expect(await counterpartOfIncoming()).toBe(outgoing);
		const {body: tag} = await agent.post('/tags').send({name: 'Example savings'}).expect(201);
		const saved = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [outgoing, incoming], tagId: tag.id})
			.expect(200);
		await agent.patch(`/bank-transactions/${outgoing}/own-transfer`).send({override: 'UNMARKED'}).expect(200);
		expect(await counterpartOfIncoming()).toBeNull();

		await agent.post(undoPath(saved.body.undoId)).expect(200, {restored: 0, skipped: 2});

		const {body: other} = await agent.get(`/bank-transactions/${incoming}`).expect(200);
		expect(other.tags).toEqual([expect.objectContaining({id: tag.id})]);
	});
});
