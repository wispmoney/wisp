import {INestApplication} from '@nestjs/common';
import type {PeriodSpending} from '@wisp/contracts';

import {PERIOD_SPENDING_FUTURE_PERIOD} from '@modules/banking/api/constants/banking-messages.constants';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const PERIOD_SPENDING = '/bank-transactions/period-spending';
const AS_OF = '2026-10-18';
const OCTOBER = {interval: 'month', period: '2026-10-01', asOf: AS_OF};
const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

describe('Period spending', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;

	beforeAll(() => {
		app = getApp();
		fixtures = new BankingFixtures(app);
	});

	/** An owner whose account's transactions were last fetched completely through `fetchedThrough`. */
	async function ownerWith(rows: ReturnType<typeof bookedRow>[], fetchedThrough = AS_OF) {
		const owner = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: owner.bankAccount.id}, {transactionsFetchedThrough: fetchedThrough});
		await fixtures.createTransactions(owner.bankAccount, rows);
		const read = async (query: Record<string, string>) =>
			(await owner.agent.get(PERIOD_SPENDING).query(query).expect(200)).body as PeriodSpending;
		return {...owner, read};
	}

	const HISTORY = [
		// History starts mid-September 2025, so October 2025 is its first complete month.
		bookedRow('2025-09-10', '-5.00', {category: 'GROCERIES'}),
		bookedRow('2025-10-10', '-40.00', {category: 'GROCERIES'}),
		bookedRow('2025-10-25', '-60.00', {category: 'GROCERIES'}),
		// Older than the six months usual counts.
		bookedRow('2026-03-05', '-999.00', {category: 'TRAVEL'}),
		...USUAL_MONTHS.flatMap((month) => [
			bookedRow(`${month}-05`, '-30.00', {category: 'GROCERIES'}),
			bookedRow(`${month}-25`, '-10.00', {category: 'GROCERIES'}),
		]),
		bookedRow('2026-09-18', '-60.00', {category: 'SHOPPING'}),
		bookedRow('2026-09-19', '-600.00', {category: 'SHOPPING'}),
	];

	it('compares a running month’s categories with the same day of the usual, previous and last year’s month', async () => {
		const other = await ownerWith([bookedRow('2026-10-02', '-777.00', {category: 'GROCERIES'})]);
		const {read} = await ownerWith([
			...HISTORY,
			bookedRow('2025-12-05', '-9.00', {category: 'ENTERTAINMENT'}),
			bookedRow('2026-10-02', '-50.00', {category: 'GROCERIES'}),
			bookedRow('2026-10-04', '-5.00', {category: 'TRAVEL'}),
			bookedRow('2026-10-05', '-20.00', {category: 'HEALTH'}),
			bookedRow('2026-10-06', '3.00', {category: 'REFUND'}),
			bookedRow('2026-10-07', '-4.00', {category: null}),
			bookedRow('2026-10-08', '2000.00', {category: 'INCOME'}),
			// Neither a left-out row nor an own transfer counts, nor a day after the given one.
			bookedRow('2026-10-09', '-100.00', {category: 'HEALTH', leftOutOfTotals: true}),
			bookedRow('2026-10-09', '-100.00', {category: null, ownTransferEvidence: 'IBAN'}),
			bookedRow('2026-10-19', '-1000.00', {category: 'GROCERIES'}),
		]);

		expect(await read(OCTOBER)).toEqual({
			baseCurrency: 'EUR',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: AS_OF,
			firstDate: '2025-09-10',
			lastCoveredDay: AS_OF,
			comparisons: {
				usual: {periods: USUAL_MONTHS.map((month) => `${month}-01`), wholePeriod: '150.00'},
				previous: {periods: ['2026-09-01'], wholePeriod: '700.00'},
				lastYear: {periods: ['2025-10-01'], wholePeriod: '100.00'},
			},
			total: {spending: '76.00', usual: '40.00', previous: '90.00', lastYear: '40.00'},
			categories: [
				{
					category: 'GROCERIES',
					count: 1,
					isNew: false,
					spending: '50.00',
					usual: '30.00',
					previous: '30.00',
					lastYear: '40.00',
				},
				{
					category: 'HEALTH',
					count: 1,
					isNew: true,
					spending: '20.00',
					usual: '0.00',
					previous: '0.00',
					lastYear: '0.00',
				},
				{
					category: 'TRAVEL',
					count: 1,
					isNew: false,
					spending: '5.00',
					usual: '0.00',
					previous: '0.00',
					lastYear: '0.00',
				},
				// What a month holds of either says nothing about the next.
				{
					category: 'UNCATEGORIZED',
					count: 1,
					isNew: false,
					spending: '4.00',
					usual: null,
					previous: null,
					lastYear: null,
				},
				{
					category: 'REFUND',
					count: 1,
					isNew: false,
					spending: '-3.00',
					usual: null,
					previous: null,
					lastYear: null,
				},
			],
			unspentCategories: [
				{category: 'ENTERTAINMENT', spending: '0.00', usual: '0.00', previous: '0.00', lastYear: '0.00'},
				{category: 'SHOPPING', spending: '0.00', usual: '10.00', previous: '60.00', lastYear: '0.00'},
			],
		} satisfies PeriodSpending);
		expect((await other.read(OCTOBER)).total.spending).toBe('777.00');
	});

	it('compares an ended month with whole months, and through the last covered day when the data stops inside it', async () => {
		const {read, bankAccount} = await ownerWith(HISTORY);
		const september = {interval: 'month', period: '2026-09-12', asOf: AS_OF};

		expect(await read(september)).toMatchObject({
			start: '2026-09-01',
			through: '2026-09-30',
			lastCoveredDay: AS_OF,
			comparisons: {
				usual: {periods: ['2026-03-01', ...USUAL_MONTHS.slice(0, 5).map((month) => `${month}-01`)]},
				previous: {periods: ['2026-08-01']},
				// History starts on 10 September 2025, so that month is not whole.
				lastYear: null,
			},
			total: {spending: '700.00', usual: '199.83', previous: '40.00', lastYear: null},
		});

		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: '2026-09-20'});
		expect(await read(september)).toMatchObject({
			through: '2026-09-20',
			total: {spending: '690.00', previous: '30.00'},
		});
		// Nothing of October is in yet, so there is nothing to compare.
		expect(await read(OCTOBER)).toMatchObject({
			through: null,
			lastCoveredDay: '2026-09-20',
			total: {spending: '0.00', usual: null, previous: null, lastYear: null},
			categories: [],
		});
	});

	it('leaves a month with missing days out of usual, and compares it with nothing', async () => {
		const {read, bankAccount} = await ownerWith(HISTORY);
		// A reconnect whose bank sent nothing between 6 and 9 August.
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-08-10', syncCoveredThrough: AS_OF},
		);

		expect((await read(OCTOBER)).comparisons.usual?.periods).toEqual([
			'2026-03-01',
			'2026-04-01',
			'2026-05-01',
			'2026-06-01',
			'2026-07-01',
			'2026-09-01',
		]);
		expect(await read({interval: 'month', period: '2026-08-01', asOf: AS_OF})).toMatchObject({
			through: '2026-08-31',
			comparisons: {usual: null, previous: null, lastYear: null},
			total: {usual: null, previous: null, lastYear: null},
		});

		// The data stops on 20 August, after the same gap.
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredThrough: '2026-08-20', transactionsFetchedThrough: '2026-08-20'},
		);
		expect(await read({interval: 'month', period: '2026-08-01', asOf: AS_OF})).toMatchObject({
			through: '2026-08-20',
			comparisons: {usual: null, previous: null, lastYear: null},
		});
	});

	it('counts no day of a month between two stretches of data, and a month they cover in part up to its last covered day', async () => {
		const {read, bankAccount} = await ownerWith(
			HISTORY.filter(({bookingDate}) => bookingDate! < '2026-04-20' || bookingDate! >= '2026-06-05'),
		);
		// A reconnect whose bank sent nothing between 5 April and 5 June.
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-06-05', syncCoveredThrough: AS_OF},
		);

		expect(await read({interval: 'month', period: '2026-04-01', asOf: AS_OF})).toMatchObject({
			through: '2026-04-05',
			lastCoveredDay: AS_OF,
			total: {spending: '30.00'},
		});
		expect(await read({interval: 'month', period: '2026-05-01', asOf: AS_OF})).toMatchObject({
			through: null,
			lastCoveredDay: AS_OF,
			total: {spending: '0.00', usual: null, previous: null, lastYear: null},
			categories: [],
		});
	});

	it('compares a year with up to three complete years, through the same date while it runs', async () => {
		const {read} = await ownerWith([
			bookedRow('2021-06-01', '-1.00'),
			...['2022', '2023', '2024', '2025'].flatMap((year, index) => [
				bookedRow(`${year}-10-18`, `-${(index + 1) * 100}.00`),
				bookedRow(`${year}-10-19`, '-30.00'),
			]),
			bookedRow('2026-02-01', '-500.00'),
		]);

		expect(await read({interval: 'year', period: '2026-01-01', asOf: AS_OF})).toMatchObject({
			start: '2026-01-01',
			end: '2026-12-31',
			through: AS_OF,
			comparisons: {
				usual: {periods: ['2023-01-01', '2024-01-01', '2025-01-01'], wholePeriod: '330.00'},
				previous: {periods: ['2025-01-01'], wholePeriod: '430.00'},
				lastYear: null,
			},
			total: {spending: '500.00', usual: '300.00', previous: '400.00', lastYear: null},
		});
		expect(await read({interval: 'year', period: '2024-01-01', asOf: AS_OF})).toMatchObject({
			comparisons: {usual: {periods: ['2022-01-01', '2023-01-01']}},
			total: {spending: '330.00', usual: '180.00'},
		});
		// 2022 is the only complete year before 2023: one is not usual, but it is the previous one.
		expect(await read({interval: 'year', period: '2023-01-01', asOf: AS_OF})).toMatchObject({
			through: '2023-12-31',
			comparisons: {usual: null},
			total: {spending: '230.00', usual: null, previous: '130.00'},
		});
	});

	it.each([
		['an unknown interval', {interval: 'fortnight'}],
		['an impossible day', {period: '2026-02-30'}],
		['a missing day', {asOf: undefined}],
	])('refuses %s', async (_case, query) => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await agent
			.get(PERIOD_SPENDING)
			.query({...OCTOBER, ...query})
			.expect(400);
	});

	it('refuses a period after the given day, saying why', async () => {
		const {agent} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {body} = await agent
			.get(PERIOD_SPENDING)
			.query({...OCTOBER, period: '2026-11-01'})
			.expect(400);
		expect(body.message).toBe(PERIOD_SPENDING_FUTURE_PERIOD);
	});
});
