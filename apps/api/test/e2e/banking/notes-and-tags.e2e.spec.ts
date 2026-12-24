import {TAG_ERROR_MESSAGES} from '@wisp/contracts';
import type {
	BankTransaction,
	BankTransactionCounts,
	BankTransactionsResponse,
	ScopedTagSpending,
	TagWithCount,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {bankRow} from '../../utils/bank-rows';
import {deadlockOnce} from '../../utils/deadlock';
import {createOwner} from '../../utils/owner';
import {UNDOABLE} from '../../utils/undoable';
import {rowLock} from '../../utils/wait-utils';

describe('Notes and tags', () => {
	async function seed() {
		const {id, agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								bankRow('2026-08-10', '-240.00', {description: 'Example Hotel', category: 'TRAVEL'}),
								bankRow('2026-08-11', '-60.50', {
									description: 'Example Railways',
									category: 'TRANSPORTATION',
								}),
								bankRow('2026-08-12', '-18.00', {
									description: 'Example Museum',
									category: 'ENTERTAINMENT',
								}),
								bankRow('2026-08-25', '2000.00', {description: 'Example Employer', category: 'INCOME'}),
							],
						},
					],
				},
			],
		});
		const [hotel, train, museum, salary] = bankData[0].bankAccounts[0].transactionIds;
		return {id, agent, hotel, train, museum, salary};
	}

	const listed = async (agent: TestAgent, query: Record<string, string | string[]> = {}) =>
		(await agent.get('/bank-transactions').query(query).expect(200)).body as BankTransactionsResponse;
	const tags = async (agent: TestAgent) => (await agent.get('/tags').expect(200)).body as TagWithCount[];

	it('saves a note, returns it with the row and in the list, finds the row by it, and removes it when emptied', async () => {
		const {agent, hotel} = await seed();

		const saved = await agent
			.patch(`/bank-transactions/${hotel}/note`)
			.send({note: '  Two nights, shared with Example Friend  '})
			.expect(200);

		expect(saved.body).toMatchObject({id: hotel, note: 'Two nights, shared with Example Friend'});
		expect((await agent.get(`/bank-transactions/${hotel}`).expect(200)).body).toMatchObject({
			note: 'Two nights, shared with Example Friend',
		});
		const found = await listed(agent, {'filter[search]': 'example friend'});
		expect(found.transactions.map(({id, note}) => ({id, note}))).toEqual([
			{id: hotel, note: 'Two nights, shared with Example Friend'},
		]);

		await agent
			.patch(`/bank-transactions/${hotel}/note`)
			.send({note: 'x'.repeat(1001)})
			.expect(400);
		const emptied = await agent.patch(`/bank-transactions/${hotel}/note`).send({note: '   '}).expect(200);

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
			.send({transactionIds: [hotel, train], tagId: holiday.id})
			.expect(200);
		expect(bulk.body).toEqual({updated: 2, ...UNDOABLE});
		expect(
			(
				await agent
					.patch('/bank-transactions/bulk-tag')
					.send({transactionIds: [hotel, train], tagId: holiday.id})
					.expect(200)
			).body,
		).toEqual({updated: 0});
		const one = await agent
			.put(`/bank-transactions/${museum}/tags`)
			.send({tagIds: [work.id, holiday.id]})
			.expect(200);
		expect((one.body as BankTransaction).tags).toEqual([
			{id: holiday.id, name: 'Holiday', color: 'blue'},
			{id: work.id, name: 'Work', color: 'orange'},
		]);
		await agent
			.put(`/bank-transactions/${salary}/tags`)
			.send({tagIds: [work.id]})
			.expect(200);
		const retagged = await agent
			.put(`/bank-transactions/${museum}/tags`)
			.send({tagIds: [holiday.id]})
			.expect(200);
		expect((retagged.body as BankTransaction).tags).toEqual([{id: holiday.id, name: 'Holiday', color: 'blue'}]);

		const byHoliday = {'filter[tagIds][]': holiday.id};
		const tagged = await listed(agent, byHoliday);
		expect(tagged.transactions.map(({id, tags}) => ({id, tags}))).toEqual(
			[museum, train, hotel].map((id) => ({id, tags: [{id: holiday.id, name: 'Holiday', color: 'blue'}]})),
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
		expect((await agent.get(`/bank-transactions/${hotel}`).expect(200)).body.tags).toEqual([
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
		const withTags = (await listed(agent)).transactions.filter(({tags}) => tags.length > 0);
		expect(withTags.map(({id, tags}) => ({id, tags}))).toEqual([
			{id: salary, tags: [{id: work.id, name: 'Work', color: 'violet'}]},
		]);
		expect((await listed(agent, byHoliday)).total).toBe(0);
		expect((await agent.delete(`/tags/${holiday.id}`).expect(404)).body).toEqual({
			statusCode: 404,
			code: 'tag_not_found',
			message: TAG_ERROR_MESSAGES.tag_not_found,
		});
	});

	it('counts each category’s and tag’s transactions over all dates on shown accounts, as the list’s filters find them', async () => {
		const euros = [
			bankRow('2026-08-10', '-240.00', {category: 'TRAVEL'}),
			bankRow('2026-08-11', '-60.50', {category: 'TRANSPORTATION'}),
			bankRow('2026-08-25', '2000.00', {category: 'INCOME'}),
			bankRow('2019-03-02', '-120.00', {category: 'TRAVEL'}),
			bankRow('2026-08-13', '-9.00', {category: 'NEEDS_REVIEW'}),
			bankRow('2026-08-14', '-7.00', {category: null, categoryStatus: 'FAILED'}),
			bankRow('2026-08-15', '-100.00', {category: null, description: 'Exchanged to GBP'}),
		];
		const hiddenEuros = [
			bankRow('2026-08-10', '-80.00', {category: 'TRAVEL'}),
			bankRow('2026-08-16', '-5.00', {category: 'NEEDS_REVIEW'}),
		];
		const pounds = [bankRow('2026-08-15', '85.00', {category: null, description: 'Exchanged to GBP'})];
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{transactions: euros},
						{transactions: hiddenEuros, hidden: true},
						{currency: 'GBP', transactions: pounds},
					],
				},
			],
		});
		const [shown, hidden] = bankData[0].bankAccounts;
		const [hotel, train, salary] = shown.transactionIds;
		const [hiddenHotel] = hidden.transactionIds;
		const holiday = (await agent.post('/tags').send({name: 'Holiday'}).expect(201)).body as TagWithCount;
		const work = (await agent.post('/tags').send({name: 'Work'}).expect(201)).body as TagWithCount;
		await agent.post('/tags').send({name: 'Unused'}).expect(201);
		await agent
			.patch('/bank-transactions/bulk-tag')
			.send({transactionIds: [hotel, train, hiddenHotel], tagId: holiday.id})
			.expect(200);
		await agent
			.put(`/bank-transactions/${salary}/tags`)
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
		const {agent} = await createOwner();
		await agent.post('/tags').send(body).expect(400);
		expect(await tags(agent)).toEqual([]);
	});

	it.each([
		['a colour outside the palette', {color: 'red'}],
		['no name and no colour', {}],
		['no colour', {color: null}],
		['a blank name', {name: '  '}],
	])('refuses a tag change with %s and keeps the tag', async (_case, body) => {
		const {agent} = await createOwner();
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

		expect(bulk.body).toEqual({updated: 2, ...UNDOABLE});
		const tagged = await listed(agent, {'filter[tagIds][]': trip.id});
		expect(tagged.transactions.map(({id}) => id).sort()).toEqual([hotel, train].sort());
	});

	it('merges one tag into another: its rows get the kept tag once, and the merged tag is deleted', async () => {
		const {agent, hotel, train, museum, salary} = await seed();
		const lisbon = (await agent.post('/tags').send({name: 'Lisbon'}).expect(201)).body as TagWithCount;
		const holiday = (await agent.post('/tags').send({name: 'Holiday'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel}/tags`)
			.send({tagIds: [lisbon.id, holiday.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${train}/tags`)
			.send({tagIds: [lisbon.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${museum}/tags`)
			.send({tagIds: [holiday.id]})
			.expect(200);

		const intoItself = await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: lisbon.id}).expect(400);
		expect(intoItself.body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'intoTagId', rule: "A tag can't be merged into itself."}],
		});
		const merged = await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: holiday.id}).expect(200);

		expect(merged.body).toEqual({id: holiday.id, name: 'Holiday', color: 'orange', transactionCount: 3});
		expect(await tags(agent)).toEqual([merged.body]);
		const tagged = (await listed(agent)).transactions.map(({id, tags}) => ({id, tags: tags.map((tag) => tag.id)}));
		expect(tagged).toEqual(
			expect.arrayContaining([
				{id: hotel, tags: [holiday.id]},
				{id: train, tags: [holiday.id]},
				{id: museum, tags: [holiday.id]},
				{id: salary, tags: []},
			]),
		);
		await agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: holiday.id}).expect(404);
	});

	it('merges and deletes a tag after Postgres cancelled each change once for a deadlock', async () => {
		const {id, agent, hotel} = await seed();
		const lisbon = (await agent.post('/tags').send({name: 'Lisbon'}).expect(201)).body as TagWithCount;
		const holiday = (await agent.post('/tags').send({name: 'Holiday'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel}/tags`)
			.send({tagIds: [lisbon.id]})
			.expect(200);

		const merged = await deadlockOnce(
			{held: rowLock('bank_transactions', hotel), wanted: rowLock('accounts', id)},
			() => agent.post(`/tags/${lisbon.id}/merge`).send({intoTagId: holiday.id}).expect(200),
		);
		expect(merged.body).toMatchObject({id: holiday.id, transactionCount: 1});
		expect(await tags(agent)).toEqual([merged.body]);

		await deadlockOnce({held: rowLock('tags', holiday.id), wanted: rowLock('accounts', id)}, () =>
			agent.delete(`/tags/${holiday.id}`).expect(204),
		);
		expect(await tags(agent)).toEqual([]);
	});

	it('refuses to merge into another owner’s tag and changes nothing', async () => {
		const {agent, hotel} = await seed();
		const other = await seed();
		const mine = (await agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;
		const theirs = (await other.agent.post('/tags').send({name: 'Trip'}).expect(201)).body as TagWithCount;
		await agent
			.put(`/bank-transactions/${hotel}/tags`)
			.send({tagIds: [mine.id]})
			.expect(200);

		await agent.post(`/tags/${mine.id}/merge`).send({intoTagId: theirs.id}).expect(404);

		expect(await tags(agent)).toEqual([{...mine, transactionCount: 1}]);
		expect(await tags(other.agent)).toEqual([{...theirs, transactionCount: 0}]);
	});

	it('compares each tag’s spending like the period’s total, as the list totals the rows it opens, counting a row with two tags toward both and once in the tagged total', async () => {
		const asOf = '2026-10-18';
		const trip = {name: 'Trip', color: 'blue'} as const;
		const work = {name: 'Work', color: 'orange'} as const;
		const {agent} = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactionsFetchedThrough: asOf,
							transactions: [
								bankRow('2025-09-10', '-1.00'),
								bankRow('2025-10-10', '-70.00', {tags: [work]}),
								bankRow('2026-08-05', '-30.00', {tags: [work]}),
								bankRow('2026-09-18', '-60.00', {tags: [work]}),
								bankRow('2026-09-19', '-600.00', {tags: [work]}),
								bankRow('2026-10-02', '-240.00', {category: 'TRAVEL', tags: [trip]}),
								bankRow('2026-10-03', '-60.50', {category: 'TRANSPORTATION', tags: [trip, work]}),
								bankRow('2026-10-04', '40.00', {category: 'REFUND', tags: [trip]}),
								bankRow('2026-10-05', '2000.00', {category: 'INCOME', tags: [work]}),
								bankRow('2026-10-06', '-5.00', {leftOutOfTotals: true, tags: [work]}),
								bankRow('2026-10-07', '-500.00'),
								bankRow('2026-10-19', '-1000.00', {tags: [trip]}),
							],
						},
					],
				},
			],
		});
		await agent.post('/tags').send({name: 'Unused'}).expect(201);
		const idOf = Object.fromEntries((await tags(agent)).map(({id, name}) => [name, id]));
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
					id: idOf.Trip,
					...trip,
					isNew: true,
					spending: '260.50',
					usual: '0.00',
					previous: '0.00',
					lastYear: '0.00',
				},
				{
					id: idOf.Work,
					...work,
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
				{id: idOf.Work, spending: '750.50', usual: null, isNew: false},
				{id: idOf.Trip, spending: '260.50', usual: null, isNew: true},
			],
		});
	});

	it.each([
		[
			'a period that has not begun',
			{interval: 'month', period: '2026-11-01'},
			{
				code: 'invalid_request',
				fields: [{field: 'period', rule: "The period can't start after the given date."}],
			},
		],
		[
			'an unknown interval',
			{interval: 'fortnight', period: '2026-10-01'},
			{
				code: 'invalid_request',
				fields: [
					{
						field: 'interval',
						rule: 'Invalid option: expected one of "week"|"month"|"quarter"|"year"|"custom"',
					},
				],
			},
		],
	])('refuses tag spending for %s', async (_, query, body) => {
		const {agent} = await createOwner();
		const refused = await agent
			.get('/tags/spending')
			.query({...query, asOf: '2026-10-18'})
			.expect(400);
		expect(refused.body).toMatchObject(body);
	});
});
