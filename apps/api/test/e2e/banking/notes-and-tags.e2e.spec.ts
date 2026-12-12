import {INestApplication} from '@nestjs/common';
import type {BankTransaction, BankTransactionsResponse, TagMonthlyTotals, TagWithCount} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

describe('Notes and tags', () => {
	let app: INestApplication<Server>;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	/** An owner with a hotel, a train ticket, a museum ticket and a salary in August. */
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

	it('creates a tag, tags rows in bulk and one by one, filters the list and its totals by it, renames it and deletes it', async () => {
		const {agent, hotel, train, museum, salary} = await seed();

		const holiday = (await agent.post('/tags').send({name: ' Holiday '}).expect(201)).body as TagWithCount;
		expect(holiday).toEqual({id: expect.any(String), name: 'Holiday', color: 'blue'});
		await agent.post('/tags').send({name: 'holiday'}).expect(409);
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
		expect(bulk.body).toEqual({updated: 2});
		// A rerun tags nothing new.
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
			.put(`/bank-transactions/${museum.id}/tags`)
			.send({tagIds: [holiday.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${salary.id}/tags`)
			.send({tagIds: [work.id]})
			.expect(200);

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
		const gifts = (await agent.post('/tags').send({name: 'Gifts'}).expect(201)).body as TagWithCount;
		expect(gifts.color).toBe('orange');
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
		await agent.delete(`/tags/${holiday.id}`).expect(404);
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

		expect(bulk.body).toEqual({updated: 2});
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

		await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: lisbon.id}).expect(400);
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

	it('totals each tag by month as the list totals that tag and month, counting a row with two tags toward both', async () => {
		const {agent, bankAccount, hotel, train, salary} = await seed();
		const [refund] = await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-09-03', '40.00', {description: 'Example Hotel', category: 'REFUND'}),
		]);
		const trip = (await agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel.id}/tags`)
			.send({tagIds: [trip.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${train.id}/tags`)
			.send({tagIds: [trip.id, work.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${salary.id}/tags`)
			.send({tagIds: [work.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${refund.id}/tags`)
			.send({tagIds: [trip.id]})
			.expect(200);

		const totals = await agent
			.get('/tags/monthly-totals')
			.query({from: '2026-07-15', to: '2026-09-30'})
			.expect(200);

		expect(totals.body).toEqual({
			baseCurrency: 'EUR',
			months: [
				{
					month: '2026-08-01',
					tags: [
						{tagId: trip.id, spending: '300.50', income: '0.00'},
						{tagId: work.id, spending: '60.50', income: '2000.00'},
					],
				},
				{month: '2026-09-01', tags: [{tagId: trip.id, spending: '-40.00', income: '0.00'}]},
			],
		});
		for (const {month, tags: monthTags} of (totals.body as TagMonthlyTotals).months)
			for (const {tagId, spending, income} of monthTags) {
				const end = month.startsWith('2026-08') ? '2026-08-31' : '2026-09-30';
				const list = await agent
					.get('/bank-transactions/totals')
					.query({'filter[tagIds][]': tagId, 'filter[date][from]': month, 'filter[date][to]': end})
					.expect(200);
				expect({spending, income}).toEqual({spending: list.body.spending, income: list.body.income});
			}
		await agent.get('/tags/monthly-totals').query({from: '2026-09-30', to: '2026-07-15'}).expect(400);
	});
});
