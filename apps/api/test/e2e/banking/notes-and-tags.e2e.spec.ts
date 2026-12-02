import {INestApplication} from '@nestjs/common';
import type {BankTransaction, BankTransactionsResponse, TagWithCount} from '@wisp/contracts';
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
		return {agent: owner.agent, hotel, train, museum, salary};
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
		expect(holiday).toEqual({id: expect.any(String), name: 'Holiday'});
		await agent.post('/tags').send({name: 'holiday'}).expect(409);
		await agent.post('/tags').send({name: '  '}).expect(400);
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		expect(await tags(agent)).toEqual([
			{id: holiday.id, name: 'Holiday', transactionCount: 0},
			{id: work.id, name: 'Work', transactionCount: 0},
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
			{id: holiday.id, name: 'Holiday'},
			{id: work.id, name: 'Work'},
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
			[museum, train, hotel].map(({id}) => ({id, tags: [{id: holiday.id, name: 'Holiday'}]})),
		);
		expect(tagged.total).toBe(3);
		expect((await agent.get('/bank-transactions/totals').query(byHoliday).expect(200)).body).toMatchObject({
			spending: '318.50',
			income: '0.00',
			count: 3,
		});
		expect(await tags(agent)).toEqual([
			{id: holiday.id, name: 'Holiday', transactionCount: 3},
			{id: work.id, name: 'Work', transactionCount: 1},
		]);

		await agent.patch(`/tags/${holiday.id}`).send({name: 'work'}).expect(409);
		const renamed = await agent.patch(`/tags/${holiday.id}`).send({name: 'Rome trip'}).expect(200);
		expect(renamed.body).toEqual({id: holiday.id, name: 'Rome trip'});
		expect((await agent.get(`/bank-transactions/${hotel.id}`).expect(200)).body.tags).toEqual([
			{id: holiday.id, name: 'Rome trip'},
		]);

		await agent.delete(`/tags/${holiday.id}`).expect(204);
		expect(await tags(agent)).toEqual([{id: work.id, name: 'Work', transactionCount: 1}]);
		const stillTagged = (await listed(agent)).transactions.filter(({tags}) => tags.length > 0);
		expect(stillTagged.map(({id, tags}) => ({id, tags}))).toEqual([
			{id: salary.id, tags: [{id: work.id, name: 'Work'}]},
		]);
		expect((await listed(agent, byHoliday)).total).toBe(0);
		await agent.delete(`/tags/${holiday.id}`).expect(404);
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
});
