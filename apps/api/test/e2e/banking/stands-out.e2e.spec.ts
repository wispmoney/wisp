import {INestApplication} from '@nestjs/common';
import type {BankTransactionCategory, OneOffPurchases, StandsOut, StandsOutItem} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import type {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const STANDS_OUT = '/bank-transactions/stands-out';
const AS_OF = '2026-10-25';
const THIS_MONTH = '2026-10';
const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const WORDS = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Ginkgo'];

const named = (name: string) => ({counterpartyName: name, description: name});
const money = (amount: number) => `-${amount.toFixed(2)}`;

/** One purchase a month, each at a payee of its own so none recurs: the six months' amounts, then this month's. */
const spend = (
	category: BankTransactionCategory,
	earlier: readonly number[],
	now: number,
	{day = '10', months = MONTHS} = {},
) =>
	[...months, THIS_MONTH].flatMap((month, index) => {
		const amount = month === THIS_MONTH ? now : earlier[index];
		const name = `${WORDS[index]} ${category.toLowerCase().replaceAll('_', ' ')}`;
		return amount > 0 ? [bookedRow(`${month}-${day}`, money(amount), {...named(name), category})] : [];
	});
const six = (amount: number) => MONTHS.map(() => amount);

/** A bill of the same payee every month. */
const bill = (
	name: string,
	amount: number,
	days: string | ((month: string) => string),
	category: BankTransactionCategory = 'INSURANCE',
) =>
	[...MONTHS, THIS_MONTH].map((month) =>
		bookedRow(`${month}-${typeof days === 'string' ? days : days(month)}`, money(amount), {
			...named(name),
			category,
		}),
	);
const RENT = bill('Example Housing', 1000, '01');
/** History reaches back before April, so every month from then on is complete. */
const START = bookedRow('2026-03-15', '-1.00', named('Example Start'));

describe('Stands out this month', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	/** An owner whose one account's data runs from its first row through `through`. */
	async function household(rows: Array<ReturnType<typeof bookedRow>>, through = AS_OF) {
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: owner.bankAccount.id}, {transactionsFetchedThrough: through});
		await fixtures.createTransactions(owner.bankAccount, rows);
		return owner;
	}
	const read = async (agent: TestAgent, asOf = AS_OF) =>
		(await agent.get(STANDS_OUT).query({asOf}).expect(200)).body as StandsOut;
	const line = (item: StandsOutItem) => {
		if ('category' in item) return `${item.kind} ${item.category}`;
		return `${item.kind} ${item.kind === 'ONE_OFF' ? item.transaction.counterpartyName : item.series.name}`;
	};
	const lines = async (agent: TestAgent, asOf = AS_OF) => (await read(agent, asOf)).items.map(line);
	const categoryLines = async (agent: TestAgent, asOf = AS_OF) =>
		(await lines(agent, asOf)).filter((text) => text.startsWith('CATEGORY'));

	it.each([
		['small', 0.1],
		['average', 1],
		['large', 10],
	])('names the same two categories above and one below for a %s budget, largest gap first', async (_, scale) => {
		const scaled = (category: BankTransactionCategory, earlier: number, now: number) =>
			spend(category, six(earlier * scale), now * scale);
		const {agent} = await household([
			START,
			...bill('Example Housing', 1000 * scale, '01'),
			...scaled('GROCERIES', 300, 480),
			...scaled('TRAVEL', 0, 90),
			...scaled('ENTERTAINMENT', 50, 130),
			...scaled('EATING_OUT', 200, 40),
			...scaled('TRANSPORTATION', 150, 30),
			// After the compared day of every earlier month, so it is not in their usual.
			...MONTHS.map((month) => bookedRow(`${month}-28`, money(90 * scale), {category: 'GROCERIES'})),
		]);

		const {items, ...rest} = await read(agent);

		expect(rest).toEqual({baseCurrency: 'EUR', month: THIS_MONTH});
		const amount = (value: number) => (value * scale).toFixed(2);
		expect(items).toEqual([
			{
				kind: 'CATEGORY_ABOVE',
				category: 'GROCERIES',
				spending: amount(480),
				usual: amount(300),
				through: AS_OF,
			},
			{kind: 'CATEGORY_ABOVE', category: 'TRAVEL', spending: amount(90), usual: '0.00', through: AS_OF},
			{
				kind: 'CATEGORY_BELOW',
				category: 'EATING_OUT',
				spending: amount(40),
				usual: amount(200),
				through: AS_OF,
			},
			expect.objectContaining({kind: 'ONE_OFF'}),
		]);
	});

	it('names no category that is within its own months, close to their average or small beside the whole month', async () => {
		const {agent} = await household([
			START,
			...RENT,
			// Over the average by far, but only 7% over the highest month.
			...spend('HEALTH', [100, 100, 100, 100, 100, 200], 214),
			// Over the highest month by 20%.
			...spend('SHOPPING', six(200), 240),
			// More than double, by less than 2% of a usual month.
			...spend('PERSONAL_CARE', six(10), 30),
			// Under half the average, but only 6% under the lowest month.
			...spend('SERVICES', [200, 200, 200, 200, 200, 90], 85),
			// 40% under the average.
			...spend('GIFTS_AND_DONATIONS', six(100), 60),
			// Nothing this month, of a category under 4% of a usual month.
			...spend('EDUCATION', six(50), 0),
		]);

		expect(await categoryLines(agent)).toEqual([]);
	});

	it('makes no line of a recurring bill that lands a few days early or late', async () => {
		const {agent} = await household([
			START,
			...RENT,
			// By the 25th, October has one that other months pay later, and misses one they have paid.
			...bill('Example Early', 300, (month) => (month === THIS_MONTH ? '24' : '27')),
			...bill('Example Late', 300, '22', 'SERVICES').slice(0, MONTHS.length),
			...spend('GROCERIES', six(300), 300),
		]);

		expect(await categoryLines(agent)).toEqual([]);
	});

	it('compares with three complete months or more, never with two', async () => {
		const groceries = (months: string[]) =>
			spend(
				'GROCERIES',
				months.map(() => 300),
				480,
				{day: '01', months},
			);
		const two = await household(groceries(MONTHS.slice(-2)));
		const three = await household(groceries(MONTHS.slice(-3)));

		expect(await categoryLines(two.agent)).toEqual([]);
		expect(await categoryLines(three.agent)).toEqual(['CATEGORY_ABOVE GROCERIES']);
	});

	it('says a category is below only from the 20th, and only up to the day the accounts paying it are covered', async () => {
		const rows = [START, ...RENT, ...spend('EATING_OUT', six(200), 40)];
		const {agent} = await household(rows);
		expect(await categoryLines(agent, '2026-10-19')).toEqual([]);
		expect(await categoryLines(agent, '2026-10-20')).toEqual(['CATEGORY_BELOW EATING_OUT']);

		const behind = await household(rows, '2026-10-15');
		expect(await categoryLines(behind.agent)).toEqual([]);

		// The rent's account is up to date; the one that pays for eating out is not.
		const split = await household([START, ...RENT]);
		const card = await fixtures.createBankAccount(split.connection, {transactionsFetchedThrough: '2026-10-19'});
		await fixtures.createTransactions(card, [START, ...spend('EATING_OUT', six(200), 40)]);
		expect(await categoryLines(split.agent)).toEqual([]);
		await fixtures.bankAccounts.update({id: card.id}, {transactionsFetchedThrough: '2026-10-21'});
		expect((await read(split.agent)).items).toContainEqual({
			kind: 'CATEGORY_BELOW',
			category: 'EATING_OUT',
			spending: '40.00',
			usual: '200.00',
			through: '2026-10-21',
		});
	});

	it('waits for no account that paid for the category only in a month left out of the comparison', async () => {
		const {agent, connection, bankAccount} = await household([
			START,
			...RENT,
			...spend('EATING_OUT', six(200), 40),
		]);
		// A reconnect left August with missing days, and an account closed since bought a meal in it.
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-08-10', syncCoveredThrough: AS_OF},
		);
		const closed = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: '2026-08-08'});
		await fixtures.createTransactions(closed, [
			bookedRow('2026-08-07', '-50.00', {...named('Example Diner'), category: 'EATING_OUT'}),
		]);

		expect(await categoryLines(agent)).toEqual(['CATEGORY_BELOW EATING_OUT']);
	});

	it('never names uncategorized spending, refunds, own transfers, exchanges or left-out transactions', async () => {
		const odd: Array<Partial<BankTransaction>> = [
			{category: null},
			{category: 'NEEDS_REVIEW'},
			{category: 'REFUND'},
			{category: null, ownTransferEvidence: 'IBAN'},
			{category: null, ...CURRENCY_EXCHANGE_EVENT},
			{leftOutOfTotals: true},
		];
		const {agent} = await household([
			START,
			...RENT,
			...spend('GROCERIES', six(300), 300),
			...spend('SHOPPING', six(100), 100),
			...odd.map((overrides, index) =>
				bookedRow('2026-10-12', '-4000.00', {...named(`${WORDS[index]} odd`), ...overrides}),
			),
		]);

		expect(await lines(agent)).toEqual(['ONE_OFF Ginkgo groceries']);
	});

	it('makes no claim that uncategorized spending could undo', async () => {
		const waiting = (month: string, amount: number) =>
			bookedRow(`${month}-11`, money(amount), {...named(`${month} unsorted`), category: null});
		const below = await household([START, ...RENT, ...spend('EATING_OUT', six(200), 40), waiting(THIS_MONTH, 150)]);
		const above = await household([
			START,
			...RENT,
			...spend('GROCERIES', six(0), 480),
			...MONTHS.map((month) => waiting(month, 500)),
		]);

		expect(await categoryLines(below.agent)).toEqual([]);
		expect(await categoryLines(above.agent)).toEqual([]);
	});

	it('names price rises and new recurring payments between the categories above and the rest, four lines at most', async () => {
		const {agent, connection} = await household([
			START,
			...RENT,
			...spend('GROCERIES', six(300), 480),
			...spend('EATING_OUT', six(200), 40),
			...bill('Example Streaming', 10, '08').slice(0, -1),
			bookedRow('2026-10-08', '-11.50', {...named('Example Streaming'), category: 'INSURANCE'}),
			// Cheaper now.
			...bill('Example Gym', 30, '09').slice(0, -1),
			bookedRow('2026-10-09', '-20.00', {...named('Example Gym'), category: 'INSURANCE'}),
			...['2026-09-25', '2026-10-02', '2026-10-09', '2026-10-16', '2026-10-23'].map((date) =>
				bookedRow(date, '-7.50', {...named('Example Boxes'), category: 'SERVICES'}),
			),
		]);

		const {items} = await read(agent);
		expect(items.map(line)).toEqual([
			'CATEGORY_ABOVE GROCERIES',
			'PRICE_RISE Example Streaming',
			'NEW_SERIES Example Boxes',
			'CATEGORY_BELOW EATING_OUT',
		]);
		expect(items[1]).toMatchObject({
			series: {currency: 'EUR', latestAmount: '11.50', merchantLogoUrl: null},
			priceChange: {amount: '1.50', since: '2026-10-08'},
			amount: '11.50',
		});
		expect(items[2]).toMatchObject({series: {typicalAmount: '7.50'}, firstDate: '2026-09-25'});

		// Both links lead to series the Recurring page lists.
		const {body} = await agent.get('/recurring-series').query({asOf: AS_OF}).expect(200);
		const keys = (body as {expenses: {series: Array<{key: string}>}}).expenses.series.map(({key}) => key);
		for (const item of [items[1], items[2]]) expect(keys).toContain('series' in item && item.series.key);

		// Hidden, a series makes no line, and its payments still belong to a recurring payment.
		const key = 'series' in items[2] ? items[2].series.key : '';
		await agent.patch(`/recurring-series/${key}/hidden`).send({hidden: true}).expect(204);
		const withoutBoxes = (await read(agent)).items;
		expect(withoutBoxes.map(line)).toEqual([
			'CATEGORY_ABOVE GROCERIES',
			'PRICE_RISE Example Streaming',
			'CATEGORY_BELOW EATING_OUT',
			'ONE_OFF Ginkgo groceries',
		]);

		// Insights' list of the month starts with the same purchase.
		const oneOffs = await agent
			.get('/bank-transactions/one-off-purchases')
			.query({interval: 'month', period: '2026-10-01', asOf: AS_OF})
			.expect(200);
		expect(withoutBoxes[3]).toMatchObject({transaction: {id: (oneOffs.body as OneOffPurchases).purchases[0].id}});

		// An account whose data starts where the payments do cannot tell whether they are new.
		const fresh = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		await fixtures.createTransactions(
			fresh,
			['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22'].map((date) =>
				bookedRow(date, '-6.00', {...named('Example Papers'), category: 'SERVICES'}),
			),
		);
		expect(await lines(agent)).not.toContain('NEW_SERIES Example Papers');
	});

	it('keeps a price rise for 45 days and a new recurring payment for 60', async () => {
		const {agent} = await household(
			[
				START,
				...RENT,
				...bill('Example Streaming', 10, '08').slice(0, -2),
				bookedRow('2026-09-08', '-11.50', {...named('Example Streaming'), category: 'INSURANCE'}),
				bookedRow('2026-10-08', '-11.50', {...named('Example Streaming'), category: 'INSURANCE'}),
				// Another amount every month: no settled price to go up from.
				...['-20.00', '-22.00', '-24.20', '-22.00', '-24.20', '-22.00', '-24.20'].map((amount, index) =>
					bookedRow(`2026-${String(index + 4).padStart(2, '0')}-11`, amount, {
						...named('Example Courses'),
						category: 'EDUCATION',
					}),
				),
				...['2026-08-26', '2026-09-02', '2026-09-09', '2026-09-16', '2026-09-23'].flatMap((date) => [
					bookedRow(date, '-7.50', {...named('Example Boxes'), category: 'SERVICES'}),
				]),
				...['2026-09-30', '2026-10-07', '2026-10-14', '2026-10-21'].map((date) =>
					bookedRow(date, '-7.50', {...named('Example Boxes'), category: 'SERVICES'}),
				),
			],
			'2026-10-26',
		);
		const series = async (asOf: string) => (await lines(agent, asOf)).filter((text) => !text.startsWith('ONE'));

		expect(await series('2026-08-31')).toEqual(['NEW_SERIES Example Boxes']);
		expect(await series('2026-10-23')).toEqual(['PRICE_RISE Example Streaming', 'NEW_SERIES Example Boxes']);
		expect(await series('2026-10-25')).toEqual(['NEW_SERIES Example Boxes']);
		expect(await series('2026-10-26')).toEqual([]);
	});

	it('names a new recurring payment that already went up once, as a price rise', async () => {
		const {agent} = await household(
			[
				START,
				...RENT,
				...['2026-09-04', '2026-09-11', '2026-09-18', '2026-09-25', '2026-10-02', '2026-10-09'].map((date) =>
					bookedRow(date, '-7.50', {...named('Example Boxes'), category: 'SERVICES'}),
				),
				...['2026-10-16', '2026-10-23'].map((date) =>
					bookedRow(date, '-9.50', {...named('Example Boxes'), category: 'SERVICES'}),
				),
				// One extra-large box since is no new price.
				bookedRow('2026-10-30', '-30.00', {...named('Example Boxes'), category: 'SERVICES'}),
			],
			'2026-10-30',
		);

		const boxes = (await read(agent, '2026-10-30')).items.filter((item) => line(item).endsWith('Example Boxes'));
		expect(boxes.map(line)).toEqual(['PRICE_RISE Example Boxes']);
		expect(boxes[0]).toMatchObject({priceChange: {amount: '2.00', since: '2026-10-16'}, amount: '9.50'});
	});

	it('names a price rise from the lowest price of its 45 days, and none for a price that only fell', async () => {
		const weekly = (name: string, prices: string[]) =>
			[
				'2026-08-28',
				'2026-09-04',
				'2026-09-11',
				'2026-09-18',
				'2026-09-25',
				'2026-10-02',
				'2026-10-09',
				'2026-10-16',
			].map((date, index) =>
				bookedRow(date, `-${prices[Math.floor(index / 3)]}`, {...named(name), category: 'SERVICES'}),
			);
		const {agent} = await household(
			[
				START,
				...RENT,
				...weekly('Example Boxes', ['20.00', '10.00', '15.00']),
				...weekly('Example Papers', ['20.00', '15.00', '10.00']),
			],
			'2026-10-16',
		);

		const {items} = await read(agent, '2026-10-16');
		const rises = items.filter(({kind}) => kind === 'PRICE_RISE');
		expect(rises.map(line)).toEqual(['PRICE_RISE Example Boxes']);
		expect(rises[0]).toMatchObject({priceChange: {amount: '5.00', since: '2026-10-09'}, amount: '15.00'});
	});

	it('names a past month’s price rise under the account that paid the bill then', async () => {
		const paid = (date: string, amount: string) =>
			bookedRow(date, amount, {counterpartyName: 'Example Streaming', description: null, category: 'SERVICES'});
		const {agent, bankAccount, connection} = await household([
			START,
			...RENT,
			...['03', '04', '05', '06'].map((month) => paid(`2026-${month}-28`, '-10.00')),
			paid('2026-07-28', '-11.50'),
		]);
		const moved = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		await fixtures.createTransactions(moved, [
			START,
			...['08', '09', '10'].map((month) => paid(`2026-${month}-08`, '-11.50')),
		]);
		const july = async (account: {id: string}) =>
			(
				await agent
					.get(STANDS_OUT)
					.query({
						asOf: AS_OF,
						'scope[countThrough]': 'commonCoveredDay',
						'scope[bankAccountIds][]': account.id,
						'scope[interval]': 'month',
						'scope[period]': '2026-07-01',
					})
					.expect(200)
			).body as StandsOut;

		expect((await july(bankAccount)).items).toContainEqual(
			expect.objectContaining({kind: 'PRICE_RISE', priceChange: expect.objectContaining({since: '2026-07-28'})}),
		);
		expect((await july(moved)).items.map(line)).not.toContain('PRICE_RISE Example Streaming');
	});

	it('names nothing while there is no main currency', async () => {
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: null});
		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: AS_OF});
		await fixtures.createTransactions(bankAccount, [START, ...RENT, ...spend('GROCERIES', six(300), 480)]);

		expect(await read(agent)).toEqual({baseCurrency: null, month: THIS_MONTH, items: []});
		await agent.get(STANDS_OUT).query({asOf: 'today'}).expect(400);
	});
});
