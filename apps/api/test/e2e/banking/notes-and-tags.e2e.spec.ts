import {INestApplication} from '@nestjs/common';
import {TAG_ERROR_MESSAGES} from '@wisp/contracts';
import type {
	BankTransaction,
	BankTransactionCounts,
	BankTransactionsResponse,
	ScopedTagSpending,
	TagWithCount,
} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';

import {PERIOD_SPENDING_FUTURE_PERIOD, TAG_MERGE_SAME} from '@modules/banking/api/constants/banking-messages.constants';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

describe('Notes and tags', () => {
	let app: INestApplication<Server>;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	async function seed() {
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const [hotel, train, museum, salary] = await fixtures.createTransactions(owner.bankAccount, [
			bookedRow('2026-08-10', '-240.00', {description: 'Example Hotel', category: 'TRAVEL'}),
			bookedRow('2026-08-11', '-60.50', {description: 'Example Railways', category: 'TRANSPORTATION'}),
			bookedRow('2026-08-12', '-18.00', {description: 'Example Museum', category: 'ENTERTAINMENT'}),
			bookedRow('2026-08-25', '2000.00', {description: 'Example Employer', category: 'INCOME'}),
		]);
		return {agent: owner.agent, bankAccount: owner.bankAccount, hotel, train, museum, salary};
	}

	const listed = async (agent: TestAgent, query: Record<string, string | string[]> = {}) =>
		(await agent.get('/bank-transactions').query(query).expect(200)).body as BankTransactionsResponse;
	const tags = async (agent: TestAgent) => (await agent.get('/tags').expect(200)).body as TagWithCount[];

	it('saves a note, returns it with the row and in the list, finds the row by it, and removes it when emptied', async () => {
		const {agent, hotel} = await seed();

		const saved = await agent
			.patch(`/bank-transactions/${hotel.id}/note`)
			.send({note: '  Two nights, shared with Example Friend  '})
			.expect(200);

		expect(saved.body).toMatchObject({id: hotel.id, note: 'Two nights, shared with Example Friend'});
		expect((await agent.get(`/bank-transactions/${hotel.id}`).expect(200)).body).toMatchObject({
			note: 'Two nights, shared with Example Friend',
		});
		const found = await listed(agent, {'filter[search]': 'example friend'});
		expect(found.transactions.map(({id, note}) => ({id, note}))).toEqual([
			{id: hotel.id, note: 'Two nights, shared with Example Friend'},
		]);

		await agent
			.patch(`/bank-transactions/${hotel.id}/note`)
			.send({note: 'x'.repeat(1001)})
			.expect(400);
		const emptied = await agent.patch(`/bank-transactions/${hotel.id}/note`).send({note: '   '}).expect(200);

		expect(emptied.body).toMatchObject({note: null});
		expect((await listed(agent)).transactions.every(({note}) => note === null)).toBe(true);
	});

	it('creates a tag, tags rows in bulk and one by one, filters the list and its totals by it, lists tags by name ignoring case, renames it and deletes it', async () => {
		const {agent, hotel, train, museum, salary} = await seed();

		const holiday = (await agent.post('/tags').send({name: ' Holiday '}).expect(201)).body as TagWithCount;
		expect(holiday).toEqual({id: expect.any(String), name: 'Holiday', color: 'blue'});
		expect((await agent.post('/tags').send({name: 'holiday'}).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'tag_name_taken',
			message: TAG_ERROR_MESSAGES.tag_name_taken,
		});
		await agent.post('/tags').send({name: '  '}).expect(400);
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		expect(await tags(agent)).toEqual([
			{id: holiday.id, name: 'Holiday', color: 'blue', transactionCount: 0},
			{id: work.id, name: 'Work', color: 'orange', transactionCount: 0},
		]);

		const bulk = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [hotel.id, train.id], tagId: holiday.id})
			.expect(200);
		expect(bulk.body).toEqual({updated: 2, undoId: expect.any(String)});
		expect(
			(
				await agent
					.patch('/bank-transactions/bulk-tag')
					.send({transactionIds: [hotel.id, train.id], tagId: holiday.id})
					.expect(200)
			).body,
		).toEqual({updated: 0});
		const one = await agent
			.put(`/bank-transactions/${museum.id}/tags`)
			.send({tagIds: [work.id, holiday.id]})
			.expect(200);
		expect((one.body as BankTransaction).tags).toEqual([
			{id: holiday.id, name: 'Holiday', color: 'blue'},
			{id: work.id, name: 'Work', color: 'orange'},
		]);
		await agent
			.put(`/bank-transactions/${salary.id}/tags`)
			.send({tagIds: [work.id]})
			.expect(200);
		const retagged = await agent
			.put(`/bank-transactions/${museum.id}/tags`)
			.send({tagIds: [holiday.id]})
			.expect(200);
		expect((retagged.body as BankTransaction).tags).toEqual([{id: holiday.id, name: 'Holiday', color: 'blue'}]);

		const byHoliday = {'filter[tagIds][]': holiday.id};
		const tagged = await listed(agent, byHoliday);
		expect(tagged.transactions.map(({id, tags}) => ({id, tags}))).toEqual(
			[museum, train, hotel].map(({id}) => ({id, tags: [{id: holiday.id, name: 'Holiday', color: 'blue'}]})),
		);
		expect(tagged.total).toBe(3);
		expect((await agent.get('/bank-transactions/totals').query(byHoliday).expect(200)).body).toMatchObject({
			spending: '318.50',
			income: '0.00',
			count: 3,
		});
		expect(await tags(agent)).toEqual([
			{id: holiday.id, name: 'Holiday', color: 'blue', transactionCount: 3},
			{id: work.id, name: 'Work', color: 'orange', transactionCount: 1},
		]);

		await agent.patch(`/tags/${holiday.id}`).send({name: 'work'}).expect(409);
		const renamed = await agent.patch(`/tags/${holiday.id}`).send({name: 'Rome trip'}).expect(200);
		expect(renamed.body).toEqual({id: holiday.id, name: 'Rome trip', color: 'blue'});
		expect((await agent.get(`/bank-transactions/${hotel.id}`).expect(200)).body.tags).toEqual([
			{id: holiday.id, name: 'Rome trip', color: 'blue'},
		]);

		const recoloured = await agent.patch(`/tags/${work.id}`).send({color: 'violet'}).expect(200);
		expect(recoloured.body).toEqual({id: work.id, name: 'Work', color: 'violet'});
		const gifts = (await agent.post('/tags').send({name: 'gifts'}).expect(201)).body as TagWithCount;
		expect(gifts.color).toBe('orange');
		expect((await tags(agent)).map(({name}) => name)).toEqual(['gifts', 'Rome trip', 'Work']);
		await agent.delete(`/tags/${gifts.id}`).expect(204);
		const garden = await agent.post('/tags').send({name: 'Garden', color: 'pink'}).expect(201);
		expect(garden.body).toEqual({id: expect.any(String), name: 'Garden', color: 'pink'});
		await agent.delete(`/tags/${garden.body.id}`).expect(204);

		await agent.delete(`/tags/${holiday.id}`).expect(204);
		expect(await tags(agent)).toEqual([{id: work.id, name: 'Work', color: 'violet', transactionCount: 1}]);
		const stillTagged = (await listed(agent)).transactions.filter(({tags}) => tags.length > 0);
		expect(stillTagged.map(({id, tags}) => ({id, tags}))).toEqual([
			{id: salary.id, tags: [{id: work.id, name: 'Work', color: 'violet'}]},
		]);
		expect((await listed(agent, byHoliday)).total).toBe(0);
		expect((await agent.delete(`/tags/${holiday.id}`).expect(404)).body).toEqual({
			statusCode: 404,
			code: 'tag_not_found',
			message: TAG_ERROR_MESSAGES.tag_not_found,
		});
	});

	it('counts each category’s and tag’s transactions over all dates on shown accounts, as the list’s filters find them', async () => {
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {agent, bankAccount: shown} = owner;
		const hidden = await fixtures.createBankAccount(owner.connection, {isHidden: true});
		const [hotel, train, , salary] = await fixtures.createTransactions(shown, [
			bookedRow('2026-08-10', '-240.00', {category: 'TRAVEL'}),
			bookedRow('2026-08-11', '-60.50', {category: 'TRANSPORTATION'}),
			bookedRow('2019-03-02', '-120.00', {category: 'TRAVEL'}),
			bookedRow('2026-08-25', '2000.00', {category: 'INCOME'}),
			bookedRow('2026-08-13', '-9.00', {category: 'NEEDS_REVIEW'}),
			bookedRow('2026-08-14', '-7.00', {category: null, categoryStatus: 'FAILED'}),
			bookedRow('2026-08-15', '-100.00', {
				category: null,
				categoryStatus: 'NOT_APPLICABLE',
				...CURRENCY_EXCHANGE_EVENT,
			}),
		]);
		const [hiddenHotel] = await fixtures.createTransactions(hidden, [
			bookedRow('2026-08-10', '-80.00', {category: 'TRAVEL'}),
			bookedRow('2026-08-16', '-5.00', {category: 'NEEDS_REVIEW'}),
		]);
		const holiday = (await agent.post('/tags').send({name: 'Holiday'}).expect(201)).body as TagWithCount;
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		await agent.post('/tags').send({name: 'Unused'}).expect(201);
		await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [hotel.id, train.id, hiddenHotel.id], tagId: holiday.id})
			.expect(200);
		await agent
			.put(`/bank-transactions/${salary.id}/tags`)
			.send({tagIds: [work.id]})
			.expect(200);

		const counts = (await agent.get('/bank-transactions/counts').expect(200)).body as BankTransactionCounts;

		expect(counts).toEqual({
			categories: [
				{category: 'INCOME', transactionCount: 1},
				{category: 'TRANSPORTATION', transactionCount: 1},
				{category: 'TRAVEL', transactionCount: 2},
				{category: 'UNCATEGORIZED', transactionCount: 2},
			],
			tags: [
				{tagId: holiday.id, transactionCount: 2},
				{tagId: work.id, transactionCount: 1},
			].sort((a, b) => (a.tagId < b.tagId ? -1 : 1)),
		});
		const onShown = {'filter[bankAccountIds][]': shown.id};
		for (const {category, transactionCount} of counts.categories) {
			expect((await listed(agent, {...onShown, 'filter[categories][]': category})).total).toBe(transactionCount);
		}
		for (const {tagId, transactionCount} of counts.tags) {
			expect((await listed(agent, {...onShown, 'filter[tagIds][]': tagId})).total).toBe(transactionCount);
		}
		expect((await tags(agent)).find(({id}) => id === holiday.id)).toMatchObject({transactionCount: 3});
	});

	it.each([
		['a colour outside the palette', {name: 'Work', color: 'red'}],
		['a null colour', {name: 'Work', color: null}],
	])('refuses a new tag with %s and saves nothing', async (_case, body) => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await agent.post('/tags').send(body).expect(400);
		expect(await tags(agent)).toEqual([]);
	});

	it.each([
		['a colour outside the palette', {color: 'red'}],
		['no name and no colour', {}],
		['no colour', {color: null}],
		['a blank name', {name: '  '}],
	])('refuses a tag change with %s and keeps the tag', async (_case, body) => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		await agent.patch(`/tags/${work.id}`).send(body).expect(400);
		expect(await tags(agent)).toEqual([{id: work.id, name: 'Work', color: 'blue', transactionCount: 0}]);
	});

	it('tags every row the list’s filter matches', async () => {
		const {agent, hotel, train} = await seed();
		const trip = (await agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;

		const bulk = await agent
			.patch('/bank-transactions/bulk-tag')
			.send({filter: {categories: ['TRAVEL', 'TRANSPORTATION']}, tagId: trip.id})
			.expect(200);

		expect(bulk.body).toEqual({updated: 2, undoId: expect.any(String)});
		const tagged = await listed(agent, {'filter[tagIds][]': trip.id});
		expect(tagged.transactions.map(({id}) => id).sort()).toEqual([hotel.id, train.id].sort());
	});

	it('merges one tag into another: its rows get the kept tag once, and the merged tag is deleted', async () => {
		const {agent, hotel, train, museum, salary} = await seed();
		const lisbon = (await agent.post('/tags').send({name: 'Lisbon'}).expect(201)).body as TagWithCount;
		const holiday = (await agent.post('/tags').send({name: 'Holiday'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel.id}/tags`)
			.send({tagIds: [lisbon.id, holiday.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${train.id}/tags`)
			.send({tagIds: [lisbon.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${museum.id}/tags`)
			.send({tagIds: [holiday.id]})
			.expect(200);

		const intoItself = await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: lisbon.id}).expect(400);
		expect(intoItself.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'intoTagId', rule: TAG_MERGE_SAME}],
		});
		const merged = await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: holiday.id}).expect(200);

		expect(merged.body).toEqual({id: holiday.id, name: 'Holiday', color: 'orange', transactionCount: 3});
		expect(await tags(agent)).toEqual([merged.body]);
		const tagged = (await listed(agent)).transactions.map(({id, tags}) => ({id, tags: tags.map((tag) => tag.id)}));
		expect(tagged).toEqual(
			expect.arrayContaining([
				{id: hotel.id, tags: [holiday.id]},
				{id: train.id, tags: [holiday.id]},
				{id: museum.id, tags: [holiday.id]},
				{id: salary.id, tags: []},
			]),
		);
		await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: holiday.id}).expect(404);
	});

	it('refuses to merge into another owner’s tag and changes nothing', async () => {
		const {agent, hotel} = await seed();
		const other = await seed();
		const mine = (await agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;
		const theirs = (await other.agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel.id}/tags`)
			.send({tagIds: [mine.id]})
			.expect(200);

		await agent.post(`/tags/${mine.id}/merge`).send({intoTagId: theirs.id}).expect(404);

		expect(await tags(agent)).toEqual([{...mine, transactionCount: 1}]);
		expect(await tags(other.agent)).toEqual([{...theirs, transactionCount: 0}]);
	});

	it('compares each tag’s spending like the period’s total, as the list totals the rows it opens, counting a row with two tags toward both and once in the tagged total', async () => {
		const asOf = '2026-10-18';
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: asOf});
		const [trip, work] = (await Promise.all(
			['Trip', 'Work'].map(async (name) => (await agent.post('/tags').send({name}).expect(201)).body),
		)) as TagWithCount[];
		await agent.post('/tags').send({name: 'Unused'}).expect(201);
		const tagged: Array<[ReturnType<typeof bookedRow>, TagWithCount[]]> = [
			[bookedRow('2025-09-10', '-1.00'), []],
			[bookedRow('2025-10-10', '-70.00'), [work]],
			[bookedRow('2026-08-05', '-30.00'), [work]],
			[bookedRow('2026-09-18', '-60.00'), [work]],
			[bookedRow('2026-09-19', '-600.00'), [work]],
			[bookedRow('2026-10-02', '-240.00', {category: 'TRAVEL'}), [trip]],
			[bookedRow('2026-10-03', '-60.50', {category: 'TRANSPORTATION'}), [trip, work]],
			[bookedRow('2026-10-04', '40.00', {category: 'REFUND'}), [trip]],
			[bookedRow('2026-10-05', '2000.00', {category: 'INCOME'}), [work]],
			[bookedRow('2026-10-06', '-5.00', {leftOutOfTotals: true}), [work]],
			[bookedRow('2026-10-07', '-500.00'), []],
			[bookedRow('2026-10-19', '-1000.00'), [trip]],
		];
		const rows = await fixtures.createTransactions(
			bankAccount,
			tagged.map(([row]) => row),
		);
		for (const [index, [, tags]] of tagged.entries())
			await agent
				.put(`/bank-transactions/${rows[index].id}/tags`)
				.send({tagIds: tags.map(({id}) => id)})
				.expect(200);
		const read = async (query: Record<string, string>) =>
			(await agent.get('/tags/spending').query(query).expect(200)).body as ScopedTagSpending;

		const october = await read({interval: 'month', period: '2026-10-07', asOf});
		expect(october).toEqual({
			baseCurrency: 'EUR',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: asOf,
			unspentTags: [],
			scope: expect.objectContaining({from: '2026-10-01', through: asOf}),
			tagged: '260.50',
			tags: [
				{
					id: trip.id,
					name: 'Trip',
					color: trip.color,
					isNew: true,
					spending: '260.50',
					usual: '0.00',
					previous: '0.00',
					lastYear: '0.00',
				},
				{
					id: work.id,
					name: 'Work',
					color: work.color,
					isNew: false,
					spending: '60.50',
					usual: '15.00',
					previous: '60.00',
					lastYear: '70.00',
				},
			],
		});
		for (const tag of october.tags) {
			const list = await agent
				.get('/bank-transactions/totals')
				.query({
					'filter[tagIds][]': tag.id,
					'filter[cashFlows][]': 'SPENDING',
					'filter[date][from]': october.start,
					'filter[date][to]': october.through!,
				})
				.expect(200);
			expect(tag.spending).toBe(list.body.spending);
		}

		expect(await read({interval: 'year', period: '2026-01-01', asOf})).toMatchObject({
			through: asOf,
			tagged: '950.50',
			tags: [
				{id: work.id, spending: '750.50', usual: null, isNew: false},
				{id: trip.id, spending: '260.50', usual: null, isNew: true},
			],
		});
	});

	it.each([
		[
			'a period that has not begun',
			{interval: 'month', period: '2026-11-01'},
			{code: 'invalid_request', fields: [{field: 'period', rule: PERIOD_SPENDING_FUTURE_PERIOD}]},
		],
		[
			'an unknown interval',
			{interval: 'fortnight', period: '2026-10-01'},
			{
				code: 'invalid_request',
				fields: [
					{
						field: 'interval',
						rule: 'interval must be one of the following values: week, month, quarter, year, custom',
					},
				],
			},
		],
	])('refuses tag spending for %s', async (_, query, body) => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const refused = await agent
			.get('/tags/spending')
			.query({...query, asOf: '2026-10-18'})
			.expect(400);
		expect(refused.body).toMatchObject(body);
	});
});
