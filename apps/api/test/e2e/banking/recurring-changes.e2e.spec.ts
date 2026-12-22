import type {RecurringChanges, TestBankAccountInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {addDays} from '@modules/banking/banking.utils';

import {bankRow, named} from '../../utils/bank-rows';
import {createOwner} from '../../utils/owner';

const CHANGES = '/recurring-series/changes';
const AS_OF = '2026-10-25';
const MONTHS = ['03', '04', '05', '06', '07', '08', '09', '10'].map((month) => `2026-${month}`);

const service = (name: string) => ({...named(name), category: 'SERVICES' as const});
const monthly = (name: string, price: (month: string) => string, {from = '2026-03', to = '2026-10', day = '08'} = {}) =>
	MONTHS.filter((month) => from <= month && month <= to).map((month) =>
		bankRow(`${month}-${day}`, price(month), service(name)),
	);

describe('Recurring changes of a month', () => {
	async function household(...accounts: TestBankAccountInput[]) {
		const {agent} = await createOwner({
			bankData: [{accounts: accounts.map((account) => ({transactionsFetchedThrough: AS_OF, ...account}))}],
		});
		return agent;
	}
	const read = async (agent: TestAgent, month: string, asOf = AS_OF) =>
		(await agent.get(CHANGES).query({month, asOf}).expect(200)).body as RecurringChanges;
	const lines = async (agent: TestAgent, month: string, asOf = AS_OF) =>
		(await read(agent, month, asOf)).changes.map((change) =>
			change.kind === 'NEW_SERIES'
				? `new ${change.series.name} ${change.firstDate} ${change.amount}`
				: `price ${change.series.name} ${change.priceChange.since} ${change.priceChange.amount} ${change.amount}`,
		);

	it('lists the price changes and new bills of the month asked for, at the prices of that month', async () => {
		const streaming = (month: string) => {
			if (month < '2026-06') return '-10.00';
			if (month < '2026-08') return '-11.50';
			return month < '2026-09' ? '-11.90' : '-9.00';
		};
		const agent = await household({
			transactions: [
				...monthly('Example Streaming', streaming),
				...monthly('Example Gym', () => '-30.00', {from: '2026-06', to: '2026-08', day: '12'}),
				...monthly('Example Boxes', (month) => (month < '2026-09' ? '-7.50' : '-9.50'), {
					from: '2026-06',
					day: '15',
				}),
				...monthly('Example Lessons', (month) => (month < '2026-07' ? '-12.00' : '-24.00'), {
					from: '2026-06',
					day: '18',
				}),
				...monthly('Example Employer', (month) => (month < '2026-06' ? '2000.00' : '2500.00'), {day: '25'}),
			],
		});

		expect(await lines(agent, '2026-05')).toEqual([]);
		expect(await lines(agent, '2026-06')).toEqual([
			'price Example Streaming 2026-06-08 1.50 11.50',
			'new Example Gym 2026-06-12 30.00',
			'new Example Lessons 2026-06-18 12.00',
			'new Example Boxes 2026-06-15 7.50',
		]);
		expect(await lines(agent, '2026-09')).toEqual([
			'price Example Boxes 2026-09-15 2.00 9.50',
			'price Example Streaming 2026-09-08 -2.90 9.00',
		]);
		expect(await lines(agent, '2026-10')).toEqual([]);

		const {month, changes} = await read(agent, '2026-06');
		expect(month).toBe('2026-06');
		const keys = changes.map(({series}) => series.key);
		await agent.patch(`/recurring-series/${keys[1]}/hidden`).send({hidden: true}).expect(204);
		expect(await lines(agent, '2026-06')).toEqual([
			'price Example Streaming 2026-06-08 1.50 11.50',
			'new Example Lessons 2026-06-18 12.00',
			'new Example Boxes 2026-06-15 7.50',
		]);
	});

	it('counts a running month through the given date, or the day the data counts through when that is earlier', async () => {
		const transactions = monthly('Example Streaming', (month) => (month < '2026-09' ? '-10.00' : '-11.50'));
		const agent = await household({transactions});

		expect(await lines(agent, '2026-09', '2026-09-07')).toEqual([]);
		expect(await lines(agent, '2026-09', '2026-09-08')).toEqual(['price Example Streaming 2026-09-08 1.50 11.50']);

		const countedThroughThe7th = await household({transactionsFetchedThrough: '2026-09-07', transactions});
		expect(await lines(countedThroughThe7th, '2026-09', '2026-09-20')).toEqual([]);
	});

	it('calls no bill new whose account’s data starts too late to tell', async () => {
		const agent = await household(
			{
				transactions: [
					...monthly('Example Streaming', () => '-10.00'),
					...monthly('Example Gym', () => '-30.00', {from: '2026-04', day: '05'}),
				],
			},
			{transactions: monthly('Example Papers', () => '-6.00', {from: '2026-07'})},
		);

		expect(await lines(agent, '2026-03')).toEqual([]);
		expect(await lines(agent, '2026-04')).toEqual([]);
		expect(await lines(agent, '2026-07')).toEqual([]);
	});

	it('adds up the changes of a month with several, and lists none in one that ends at the price it began with', async () => {
		const FIRST_IN_JUNE = 9;
		const weekly = (name: string, inJune: string[]) =>
			Array.from({length: 26}, (_, week) => {
				const date = addDays('2026-04-03', week * 7);
				let price = '7.50';
				if (date >= '2026-06') price = inJune[Math.min(week - FIRST_IN_JUNE, 3)];
				return bankRow(date, `-${price}`, {...named(name), category: 'ENTERTAINMENT'});
			});
		const agent = await household({
			transactions: [
				...weekly('Example Boxes', ['9.00', '9.00', '8.25', '8.25']),
				...weekly('Example Papers', ['9.00', '9.00', '7.50', '7.50']),
			],
		});

		expect(await lines(agent, '2026-06')).toEqual(['price Example Boxes 2026-06-19 0.75 8.25']);
	});

	it.each([
		{what: 'a month after the date', month: '2026-11'},
		{what: 'what is no month', month: '2026-13'},
	])('refuses $what', async ({month}) => {
		const {agent} = await createOwner();

		await agent.get(CHANGES).query({month, asOf: AS_OF}).expect(400);
	});
});
