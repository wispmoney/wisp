import {randomUUID} from 'node:crypto';
import type TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {expectValidationMessage} from '../../utils/auth-utils';
import {bankRow, named} from '../../utils/bank-rows';
import {followUps, previewedBulkFollowUps} from '../../utils/follow-ups';
import {categoryState, storeNamedRows, storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdSyncLease, syncLeaseHeld, syncLeaseRequested} from '../../utils/sync-lease';
import {UNDOABLE} from '../../utils/undoable';
import {holdRow, waitForLocks} from '../../utils/wait-utils';

const EXAMPLE_CAFE = named('Example Cafe');
const EXAMPLE_BAKERY = named('Example Bakery');
const EXAMPLE_SHOP = named('Example Shop');

const PREVIEW_PATH = '/bank-transactions/bulk-category/preview';
const UPDATE_PATH = '/bank-transactions/bulk-category';

const bulkCategory = (agent: TestAgent, body: object) => agent.patch(UPDATE_PATH).send(body);
const EVERY_BULK_REQUEST = [
	(agent: TestAgent, body: object) => agent.post(PREVIEW_PATH).send(body),
	bulkCategory,
	(agent: TestAgent, body: object) => agent.patch('/bank-transactions/bulk-tag').send(body),
	(agent: TestAgent, body: object) => agent.patch('/bank-transactions/bulk-left-out-of-totals').send(body),
];

const bulkRequestBody = (filter: object) => ({filter, category: 'EATING_OUT', leftOutOfTotals: true});

describe('Bulk category', () => {
	type Seed = Awaited<ReturnType<typeof seed>>;

	async function seed() {
		const {agent} = await createOwner();
		const other = await createOwner();
		const {ids} = await storeNamedRows(agent, {
			cafeA: bankRow('2026-09-10', '-3.00', EXAMPLE_CAFE),
			cafeB: bankRow('2026-09-08', '-4.00', EXAMPLE_CAFE),
			cafeSame: bankRow('2026-09-07', '-6.00', {...EXAMPLE_CAFE, category: 'EATING_OUT'}),
			bakery: bankRow('2026-09-06', '-7.00', EXAMPLE_BAKERY),
			bakeryChoice: bankRow('2026-09-05', '-8.00', {
				...EXAMPLE_BAKERY,
				category: 'EATING_OUT',
				categorySource: 'MANUAL',
			}),
			bakeryOther: bankRow('2026-09-11', '-9.00', {
				...EXAMPLE_BAKERY,
				category: 'TRAVEL',
				categorySource: 'HISTORY',
			}),
			shop: bankRow('2026-09-04', '-10.00', EXAMPLE_SHOP),
			shopChoice: bankRow('2026-09-03', '-11.00', {...EXAMPLE_SHOP, categorySource: 'MANUAL'}),
			shopOther: bankRow('2026-09-02', '-12.00', EXAMPLE_SHOP),
		});
		const secondBank = await storeNamedRows(agent, {
			cafeOther: bankRow('2026-09-09', '-5.00', EXAMPLE_CAFE),
		});
		const {ids: otherIds} = await storeNamedRows(other.agent, {
			otherOwnersCafe: bankRow('2026-09-09', '-13.00', EXAMPLE_CAFE),
		});
		const rows = {...ids, ...secondBank.ids, ...otherIds};
		const reload = (name: keyof typeof rows) => storedRow(rows[name]);
		expect((await reload('otherOwnersCafe')).merchantKey).toBe((await reload('cafeA')).merchantKey);
		const selection = [rows.cafeA, rows.cafeB, rows.bakery, rows.shop];
		const snapshot = async () =>
			Object.fromEntries(
				await Promise.all(
					(Object.keys(rows) as (keyof typeof rows)[]).map(
						async (name) => [name, categoryState(await reload(name))] as const,
					),
				),
			);
		return {
			agent,
			secondBankId: secondBank.connectionId,
			rows,
			selection,
			reload,
			snapshot,
		};
	}

	it('previews the other rows from the selected payees that changing all would move, and selects every row with an empty filter, without saving anything', async () => {
		const {agent, rows, selection, snapshot} = await seed();
		const before = await snapshot();

		const response = await agent
			.post(PREVIEW_PATH)
			.send({transactionIds: selection, category: 'EATING_OUT'})
			.expect(200);

		expect(response.body).toEqual({
			selected: 4,
			total: 2,
			transactions: [
				{
					id: rows.bakeryOther,
					date: '2026-09-11',
					transactionDate: null,
					bookingDate: '2026-09-11',
					displayDescription: 'Example Bakery',
					amount: '-9.00000000',
					currency: 'EUR',
					amountInBaseCurrency: '-9.00',
					category: 'TRAVEL',
					categoryStatus: 'COMPLETED',
					categorySource: 'HISTORY',
					leftOutOfTotals: false,
					bankAccountHidden: false,
					action: 'APPLY',
					appliedCategory: 'EATING_OUT',
				},
				expect.objectContaining({id: rows.cafeOther, action: 'APPLY', appliedCategory: 'EATING_OUT'}),
			],
		});
		const everyRow = await agent.post(PREVIEW_PATH).send({filter: {}, category: 'EATING_OUT'}).expect(200);
		expect(everyRow.body).toMatchObject({selected: 10, total: 0});
		expect(await snapshot()).toEqual(before);
	});

	it('changes just the selected rows, and remembers them as the owner’s choices', async () => {
		const {agent, rows, selection, reload, snapshot} = await seed();
		const before = await snapshot();

		const response = await agent
			.patch(UPDATE_PATH)
			.send({transactionIds: selection, category: 'EATING_OUT'})
			.expect(200);

		expect(response.body).toEqual({updated: 4, ...UNDOABLE});
		const inputHashes = new Map<string, string | null>();
		for (const name of ['cafeA', 'cafeB', 'bakery', 'shop'] as const) {
			const row = await reload(name);
			inputHashes.set(name, row.categoryInputHash);
			expect({name, ...row}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'MANUAL',
				categoryStatus: 'COMPLETED',
				categoryProvider: null,
			});
			expect(row.categoryAppliedInputHash).toBe(row.categoryInputHash);
		}
		expect(inputHashes.get('cafeA')).toMatch(/^[\da-f]{64}$/);
		expect(inputHashes.get('cafeB')).toBe(inputHashes.get('cafeA'));
		expect(new Set(inputHashes.values()).size).toBe(3);
		const after = await snapshot();
		for (const name of ['cafeOther', 'cafeSame', 'bakeryOther', 'shopOther', 'otherOwnersCafe'] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}
		const impact = await agent
			.get(`/bank-transactions/${rows.cafeOther}/category-impact?category=SHOPPING`)
			.expect(200);
		expect(impact.body).toMatchObject({action: null, total: 0});
	});

	it('changes all rows from the selected payees that the preview lists, in one write under the sync lease of each bank', async () => {
		const {agent, secondBankId, rows, selection, reload, snapshot} = await seed();
		const before = await snapshot();
		const request = {transactionIds: selection, category: 'EATING_OUT' as const};
		const previewed = await previewedBulkFollowUps(agent, request);
		const releaseSecondBank = await holdSyncLease(secondBankId);
		const releaseFollowUpRow = await holdRow(getApp().get(DataSource), 'bank_transactions', rows.cafeOther);
		const secondBankAsked = syncLeaseRequested(secondBankId).then(() => 'waits');
		const update = agent
			.patch(UPDATE_PATH)
			.send({...request, followUps: previewed})
			.then((response) => response);
		try {
			const answered = update.then(() => 'answers');
			const blocksOnFollowUpRow = waitForLocks(getApp().get(DataSource), 1).then(() => 'blocks');
			await expect(Promise.race([secondBankAsked, blocksOnFollowUpRow, answered])).resolves.toBe('waits');
			expect(await snapshot()).toEqual(before);
			await releaseSecondBank();
			await expect(Promise.race([blocksOnFollowUpRow, answered])).resolves.toBe('blocks');
			expect(await syncLeaseHeld(secondBankId)).toBe(true);
			expect(await snapshot()).toEqual(before);
			await releaseFollowUpRow();

			const response = await update;
			expect(response.status).toBe(200);
			expect(response.body).toEqual({updated: 6, ...UNDOABLE});
		} finally {
			await releaseFollowUpRow();
			await releaseSecondBank();
			jest.restoreAllMocks();
		}
		for (const name of ['cafeA', 'cafeB', 'bakery', 'shop'] as const) {
			expect({name, ...(await reload(name))}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'MANUAL',
			});
		}
		for (const name of ['cafeOther', 'bakeryOther'] as const) {
			const row = await reload(name);
			expect({name, ...row}).toMatchObject({
				name,
				category: 'EATING_OUT',
				categorySource: 'HISTORY',
				categoryStatus: 'COMPLETED',
			});
			expect(row.categoryAppliedInputHash).toBe(row.categoryInputHash);
		}
		const after = await snapshot();
		for (const name of ['cafeSame', 'bakeryChoice', 'shopChoice', 'shopOther', 'otherOwnersCafe'] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}
	});

	it('changes every row of the owner’s that the filter matches, and the rows its preview lists', async () => {
		const {agent, rows, reload, snapshot} = await seed();
		const before = await snapshot();
		const filter = {search: 'Example Cafe', date: {from: '2026-09-08'}};

		const preview = await agent.post(PREVIEW_PATH).send({filter, category: 'SHOPPING'}).expect(200);

		expect(preview.body).toEqual({
			selected: 3,
			total: 1,
			transactions: [expect.objectContaining({id: rows.cafeSame, action: 'APPLY', appliedCategory: 'SHOPPING'})],
		});
		expect(await snapshot()).toEqual(before);

		const response = await agent
			.patch(UPDATE_PATH)
			.send({filter, category: 'SHOPPING', followUps: followUps('SHOPPING', rows.cafeSame)})
			.expect(200);

		expect(response.body).toEqual({updated: 4, ...UNDOABLE});
		for (const name of ['cafeA', 'cafeB', 'cafeOther'] as const) {
			expect({name, ...(await reload(name))}).toMatchObject({
				name,
				category: 'SHOPPING',
				categorySource: 'MANUAL',
			});
		}
		expect(await reload('cafeSame')).toMatchObject({category: 'SHOPPING', categorySource: 'HISTORY'});
		const after = await snapshot();
		for (const name of [
			'bakery',
			'bakeryChoice',
			'bakeryOther',
			'shop',
			'shopChoice',
			'shopOther',
			'otherOwnersCafe',
		] as const) {
			expect({name, ...after[name]}).toEqual({name, ...before[name]});
		}

		const {
			bankAccounts: [{transactionIds: gym}],
		} = await storeBankData(agent, {
			accounts: [
				{
					transactions: ['05', '06', '07', '08'].map((month) =>
						bankRow(`2026-${month}-12`, '-20.00', {...named('Example Gym'), category: 'SERVICES'}),
					),
				},
			],
		});
		const {body: series} = await agent
			.get(`/bank-transactions/${gym[0]}/recurring`)
			.query({asOf: '2026-08-20'})
			.expect(200);

		const seriesChange = await agent
			.patch(UPDATE_PATH)
			.send({filter: {recurringSeriesKey: series.key}, category: 'HEALTH'})
			.expect(200);

		expect(seriesChange.body).toEqual({updated: 4, ...UNDOABLE});
		for (const id of gym) {
			expect(await storedRow(id)).toMatchObject({
				category: 'HEALTH',
				categorySource: 'MANUAL',
			});
		}
		expect(await snapshot()).toEqual(after);
	});

	it.each([
		{
			selection: 'another owner’s transaction among the owner’s',
			body: ({selection, rows}: Seed) => ({transactionIds: [...selection, rows.otherOwnersCafe]}),
		},
		{
			selection: 'an unknown id among the owner’s',
			body: ({selection}: Seed) => ({transactionIds: [...selection, randomUUID()]}),
		},
		{
			selection: 'only another owner’s transactions',
			body: ({rows}: Seed) => ({transactionIds: [rows.otherOwnersCafe]}),
		},
		{
			selection: 'a filter that matches nothing',
			body: () => ({filter: {search: 'Example Bakery', date: {to: '2026-09-01'}}}),
		},
	])('refuses $selection, and writes nothing', async ({body}) => {
		const seeded = await seed();
		const {agent, snapshot} = seeded;
		const before = await snapshot();
		const selection = body(seeded);

		await agent
			.post(PREVIEW_PATH)
			.send({...selection, category: 'EATING_OUT'})
			.expect(404, refusal(404, 'transaction_not_found'));
		for (const alongside of [undefined, followUps('EATING_OUT', seeded.rows.cafeOther)]) {
			await agent
				.patch(UPDATE_PATH)
				.send({...selection, category: 'EATING_OUT', followUps: alongside})
				.expect(404, refusal(404, 'transaction_not_found'));
		}

		expect(await snapshot()).toEqual(before);
	});

	it.each([
		[
			'a top-level field',
			{search: 'Example Cafe', date: {from: '2026-09-08'}, categories: null, uncategorized: null},
		],
		['a date bound', {search: 'Example Cafe', date: {from: '2026-09-08', to: null}}],
		['an amount bound', {search: 'Example Cafe', date: {from: '2026-09-08'}, amount: {min: null}}],
	])('reads a null in %s of the filter as absent', async (_, filter) => {
		const {agent} = await seed();
		const preview = await agent.post(PREVIEW_PATH).send({filter, category: 'SHOPPING'}).expect(200);
		expect(preview.body).toMatchObject({selected: 3, total: 1});
	});

	it.each<[string, object, RegExp, typeof EVERY_BULK_REQUEST?]>([
		['an empty selection', {transactionIds: [], category: 'EATING_OUT'}, /transactionIds/],
		['ids that are not ids', {transactionIds: ['not-a-uuid'], category: 'EATING_OUT'}, /transactionIds/],
		['an unknown category', {transactionIds: [randomUUID()], category: 'NOT_A_CATEGORY'}, /category/],
		[
			'similar transactions without the category shown',
			{transactionIds: [randomUUID()], category: 'EATING_OUT', followUps: [{transactionId: randomUUID()}]},
			/followUps/,
		],
		['no selection', {category: 'EATING_OUT'}, /transactionIds or filter/],
		[
			'both ids and a filter',
			{transactionIds: [randomUUID()], filter: {}, category: 'EATING_OUT'},
			/transactionIds or filter/,
		],
		['a filter the list refuses', {filter: {categories: ['NOT_A_CATEGORY']}, category: 'EATING_OUT'}, /categories/],
		['an unknown filter name', bulkRequestBody({serch: 'Example Cafe'}), /^filter: .*"serch"/, EVERY_BULK_REQUEST],
		[
			'an unknown filter name beside a known one',
			bulkRequestBody({search: 'Example Cafe', categorys: ['SHOPPING']}),
			/^filter: .*"categorys"/,
			EVERY_BULK_REQUEST,
		],
		[
			'an unknown filter name holding null',
			bulkRequestBody({serch: null}),
			/^filter: .*"serch"/,
			EVERY_BULK_REQUEST,
		],
		[
			'an unknown date bound',
			bulkRequestBody({date: {form: '2026-09-10'}}),
			/^filter\.date: .*"form"/,
			EVERY_BULK_REQUEST,
		],
		[
			'an unknown date bound holding null',
			bulkRequestBody({date: {form: null}}),
			/^filter\.date: .*"form"/,
			EVERY_BULK_REQUEST,
		],
		[
			'an unknown amount bound',
			bulkRequestBody({amount: {minimum: '5'}}),
			/^filter\.amount: .*"minimum"/,
			EVERY_BULK_REQUEST,
		],
	])('rejects %s', async (_, body, message, requests = [bulkCategory]) => {
		const {agent, snapshot} = await seed();
		const {body: tag} = await agent.post('/tags').send({name: 'Trip'}).expect(201);
		const listed = async () =>
			(
				await agent
					.get('/bank-transactions')
					.query({pagination: {pageSize: 100}})
					.expect(200)
			).body as unknown;
		const before = {rows: await snapshot(), list: await listed()};
		for (const request of requests)
			expectValidationMessage(await request(agent, {tagId: tag.id, ...body}).expect(400), message);
		expect({rows: await snapshot(), list: await listed()}).toEqual(before);
	});
});
