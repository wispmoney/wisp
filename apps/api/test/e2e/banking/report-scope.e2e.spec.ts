import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankTransaction,
	BankTransactionTotals,
	ReportScope,
	ScopedBankBalanceTrend,
	ScopedBankTransactionBreakdown,
	ScopedBankTransactionCashFlow,
	ScopedBankTransactionSummary,
	ScopedBankTransactionsResponse,
	ScopedMerchantGroupPeriods,
	ScopedMerchantRanking,
	ScopedOneOffPurchases,
	ScopedPeriodSpending,
	ScopedRecurringExpectedPayments,
	ScopedRecurringSeriesLists,
	ScopedRecurringSummary,
	ScopedSpendingPace,
	ScopedStandsOut,
	ScopedTagSpending,
	Tag,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {
	BANKING_ACCOUNT_NOT_FOUND,
	REPORT_HIDDEN_ACCOUNT,
} from '@modules/banking/api/constants/banking-messages.constants';
import {DataCoverageService} from '@modules/banking/services/data-coverage.service';
import {MerchantSpendingService} from '@modules/banking/services/merchant-spending.service';
import {ReportScopeService} from '@modules/banking/services/report-scope.service';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const LIST = '/bank-transactions';
const SUMMARY = `${LIST}/summary`;
const PACE = `${LIST}/spending-pace`;
const BREAKDOWN = `${LIST}/breakdown`;
const TOTALS = `${LIST}/totals`;
const CASH_FLOW = `${LIST}/cash-flow`;
const PERIOD_SPENDING = `${LIST}/period-spending`;
const RANKING = '/merchants/ranking';
const TAG_SPENDING = '/tags/spending';
const ONE_OFFS = `${LIST}/one-off-purchases`;
const STANDS_OUT = `${LIST}/stands-out`;
const BALANCE_TREND = `${LIST}/balance-trend`;
const RECURRING = '/recurring-series';
const AS_OF = '2026-10-18';
const OCTOBER = {from: '2026-10-01', to: '2026-10-31'};
const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const NO_TOTALS = {spending: null, income: null, net: null, ownTransfers: null};

type AccountName = 'current' | 'late' | 'stale' | 'new' | 'gapped' | 'hidden';

const md5 = (value: string) => createHash('md5').update(value).digest('hex');
const merchant = (name: string) => ({description: name, merchantKey: `EXPENSE:${name.toLowerCase()}`});
const cents = (amount: string) => Math.round(Number(amount) * 100);
const euros = (value: number) => (value / 100).toFixed(2);

describe('Report scope', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let agent: TestAgent;
	let ids: Record<AccountName, string>;
	let strangerAccountId: string;

	beforeAll(async () => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		const {
			owner,
			connection,
			bankAccount: current,
			...household
		} = await createBankingOwner(app, {
			baseCurrency: 'EUR',
		});
		agent = household.agent;
		strangerAccountId = (await createBankingOwner(app, {baseCurrency: 'EUR'})).bankAccount.id;

		await fixtures.bankAccounts.update(
			{id: current.id},
			{
				transactionsFetchedThrough: AS_OF,
				currentBalanceAmount: '1000.00',
				balanceUpdatedAt: new Date(`${AS_OF}T12:00:00Z`),
			},
		);
		const account = (name: string, transactionsFetchedThrough: string, isHidden = false) =>
			fixtures.createBankAccount(connection, {name, transactionsFetchedThrough, isHidden});
		const late = await account('Late', '2026-10-14');
		await fixtures.bankAccounts.update(
			{id: late.id},
			{currentBalanceAmount: '500.00', balanceUpdatedAt: new Date('2026-10-14T12:00:00Z')},
		);
		const stale = await account('Stale', '2026-08-20');
		const added = await account('New', AS_OF);
		const gapped = await account('Gapped', AS_OF);
		const hidden = await account('Hidden', AS_OF, true);
		ids = {
			current: current.id,
			late: late.id,
			stale: stale.id,
			new: added.id,
			gapped: gapped.id,
			hidden: hidden.id,
		};

		const [rent, usualMarket, [trip]] = await Promise.all([
			fixtures.createTransactions(
				current,
				USUAL_MONTHS.map((month) => bookedRow(`${month}-05`, '-100.00', merchant('Example Rent'))),
			),
			fixtures.createTransactions(
				current,
				USUAL_MONTHS.map((month) => bookedRow(`${month}-20`, '-50.00', merchant('Example Market'))),
			),
			fixtures.createTransactions(current, [
				bookedRow('2026-10-02', '-30.00', merchant('Example Market')),
				bookedRow('2026-10-15', '-20.00', merchant('Example Cafe')),
			]),
		]);
		await fixtures.createTransactions(current, [
			bookedRow('2026-01-01', '-1.00'),
			bookedRow('2026-10-01', '2000.00', {category: 'INCOME'}),
			bookedRow('2026-10-03', '-7.00', {currency: 'USD', amountInBaseCurrency: null}),
			bookedRow('2026-10-04', '300.00', {currency: 'USD', amountInBaseCurrency: null, category: 'INCOME'}),
		]);
		await fixtures.createTransactions(late, [
			bookedRow('2026-01-02', '-10.00'),
			bookedRow('2026-10-10', '-12.00', {category: 'GROCERIES', ...merchant('Example Market')}),
		]);
		await fixtures.createTransactions(stale, [
			bookedRow('2026-01-03', '-10.00'),
			bookedRow('2026-05-10', '-60.00', merchant('Example Market')),
			bookedRow('2026-10-05', '-5.00'),
		]);
		const [shop] = await fixtures.createTransactions(added, [
			bookedRow('2026-10-06', '-40.00', merchant('Example Shop')),
		]);
		await fixtures.createTransactions(gapped, [
			bookedRow('2026-01-04', '-10.00'),
			bookedRow('2026-10-02', '-9.00'),
			bookedRow('2026-10-12', '-11.00'),
		]);
		await fixtures.createTransactions(hidden, [bookedRow('2026-10-08', '-999.00')]);
		const tag = async (name: string, rows: Array<{id: string}>) => {
			const {id} = (await agent.post('/tags').send({name}).expect(201)).body as Tag;
			for (const row of rows)
				await agent
					.put(`${LIST}/${row.id}/tags`)
					.send({tagIds: [id]})
					.expect(200);
		};
		await tag('Trip', [trip, shop, usualMarket.at(-1)!]);
		await tag('Home', rent);
		await app.get<Repository<BankImport>>(getRepositoryToken(BankImport)).save({
			accountId: owner.id,
			bankConnectionId: connection.id,
			fileHash: 'report-scope-gap',
			format: 'camt053',
			filesCount: 2,
			rowsParsed: 2,
			rowsAdded: 2,
			rowsAlreadyPresent: 0,
			dateFrom: '2026-10-02',
			dateTo: '2026-10-12',
			bankAccountIds: [gapped.id],
			createdBankAccountIds: [],
			statementGaps: [
				{
					bankAccountId: gapped.id,
					from: '2026-10-04',
					to: '2026-10-08',
					amount: '-5.00',
					currency: 'EUR',
				},
			],
		});
	});

	/** superagent: writes a list of one without its brackets. */
	const scopeOf = (...names: AccountName[]) => ({
		'scope[countThrough]': 'commonCoveredDay',
		...(names.length > 0 && {'scope[bankAccountIds][]': names.map((name) => ids[name])}),
	});

	async function get<T>(path: string, query: object, person = agent): Promise<T> {
		return (await person.get(path).query(query).expect(200)).body as T;
	}
	const getSummary = (names: AccountName[], month = '2026-10', asOf = AS_OF, person = agent) =>
		get<ScopedBankTransactionSummary>(SUMMARY, {month, asOf, ...scopeOf(...names)}, person);
	const getPace = (names: AccountName[], asOf = AS_OF, person = agent) =>
		get<ScopedSpendingPace>(PACE, {asOf, ...scopeOf(...names)}, person);
	const getBreakdown = (
		names: AccountName[],
		range = {from: '2026-08-01', to: AS_OF},
		by = 'category',
		{asOf, person}: {asOf: string; person: TestAgent} = {asOf: range.to, person: agent},
	) =>
		get<ScopedBankTransactionBreakdown>(
			BREAKDOWN,
			{interval: 'month', by, ...range, asOf, ...scopeOf(...names)},
			person,
		);

	const getCashFlow = (names: AccountName[], range = {from: '2026-08-01', to: AS_OF}, asOf = range.to) =>
		get<ScopedBankTransactionCashFlow>(CASH_FLOW, {interval: 'month', ...range, asOf, ...scopeOf(...names)});

	const getPeriodSpending = (names: AccountName[], period = '2026-10-01', asOf = AS_OF, person = agent) =>
		get<ScopedPeriodSpending>(PERIOD_SPENDING, {interval: 'month', period, asOf, ...scopeOf(...names)}, person);

	async function listAll(names: AccountName[], date?: {from?: string; to?: string}, asOf = AS_OF) {
		const rows: BankTransaction[] = [];
		for (let pageIndex = 0; ; pageIndex++) {
			const page = await get<ScopedBankTransactionsResponse>(LIST, {
				asOf,
				...scopeOf(...names),
				pagination: {pageIndex, pageSize: 5},
				...(date && {filter: {date}}),
			});
			rows.push(...page.transactions);
			if (rows.length >= page.total) return {rows, pages: pageIndex + 1, scope: page.scope};
		}
	}
	const sum = (rows: BankTransaction[], counted: (amount: number) => boolean) =>
		euros(
			rows
				.map(({amountInBaseCurrency}) => cents(amountInBaseCurrency ?? '0'))
				.filter(counted)
				.reduce((total, amount) => total + Math.abs(amount), 0),
		);
	const spent = (rows: BankTransaction[]) => sum(rows, (amount) => amount < 0);
	const received = (rows: BankTransaction[]) => sum(rows, (amount) => amount > 0);

	type Expected = {spending: string; income: string; through: string; pages: number};
	async function reconcile(names: AccountName[], {spending, income, through, pages}: Expected) {
		const summary = await getSummary(names);
		const pace = await getPace(names);
		const breakdown = await getBreakdown(names);
		const incomeBreakdown = await getBreakdown(names, undefined, 'source');
		const list = await listAll(names, OCTOBER);
		const cashFlow = await getCashFlow(names);
		const periodSpending = await getPeriodSpending(names);

		expect(list.pages).toBe(pages);
		expect({spending: spent(list.rows), income: received(list.rows)}).toEqual({spending, income});
		expect(summary).toMatchObject({through, totals: {spending, income}});
		expect(pace).toMatchObject({lastCoveredDay: through, spending, income});
		expect(breakdown.periods.at(-1)).toMatchObject({start: '2026-10-01', end: through, total: spending});
		expect(incomeBreakdown.periods.at(-1)).toMatchObject({end: through, total: income});
		expect(cashFlow.periods.at(-1)).toMatchObject({
			start: '2026-10-01',
			end: through,
			spending,
			income,
			net: euros(cents(income) - cents(spending)),
		});
		expect(cashFlow.scope).toEqual(breakdown.scope);
		expect(periodSpending).toMatchObject({
			through,
			lastCoveredDay: through,
			total: {spending, usual: summary.baseline.spendingByThrough},
			excluded: breakdown.periods.at(-1)!.excluded,
			scope: summary.scope,
		});
		expect(summary.scope).toMatchObject({from: '2026-10-01', through});
		expect(pace.scope).toEqual(summary.scope);
		expect(list.scope).toMatchObject({...summary.scope, newAccounts: list.scope.newAccounts});
		expect(breakdown.scope).toMatchObject({from: '2026-08-01', through, heldBackBy: summary.scope.heldBackBy});

		const {bankAccountIds, from, through: to} = summary.scope;
		expect(
			await get<BankTransactionTotals>(TOTALS, {
				'filter[bankAccountIds][]': bankAccountIds,
				filter: {date: {from, to}},
			}),
		).toMatchObject({spending, income, excluded: summary.excluded});

		const september = await listAll(names, {from: '2026-09-01', to: '2026-09-30'});
		expect(breakdown.periods.find(({start}) => start === '2026-09-01')?.total).toBe(spent(september.rows));
		expect(cashFlow.periods.find(({start}) => start === '2026-09-01')?.spending).toBe(spent(september.rows));
		return {summary, pace, breakdown, incomeBreakdown, cashFlow, periodSpending};
	}

	it('stops at the late bank’s day, names the accounts behind it and keeps the usual line beside a new account', async () => {
		const {summary, pace} = await reconcile(['current', 'late', 'stale', 'new'], {
			spending: '87.00',
			income: '2000.00',
			through: '2026-10-14',
			pages: 2,
		});

		expect(summary.scope).toEqual({
			bankAccountIds: expect.arrayContaining([ids.current, ids.late, ids.stale, ids.new]),
			from: '2026-10-01',
			through: '2026-10-14',
			heldBackBy: [{bankAccountId: ids.late, coveredThrough: '2026-10-14'}],
			outOfDate: [{bankAccountId: ids.stale, coveredThrough: '2026-08-20'}],
			newAccounts: [{bankAccountId: ids.new, coveredFrom: '2026-10-06'}],
			missingDays: [],
		});
		expect(summary.baseline).toMatchObject({months: USUAL_MONTHS, spendingByThrough: '110.00'});
		expect(summary.categories).toEqual([
			{category: 'SHOPPING', spending: '75.00', count: 3, baselineAverage: '110.00'},
			{category: 'GROCERIES', spending: '12.00', count: 1, baselineAverage: '0.00'},
		]);
		expect(pace.daily).toHaveLength(14);
		expect(pace.uncovered).toEqual([{from: 15, to: 17}]);
		expect(pace.usual).toMatchObject({months: USUAL_MONTHS, byLastCoveredDay: '110.00', month: '160.00'});
	});

	const RANKED: AccountName[] = ['current', 'late', 'stale', 'new'];
	const october = (...chosen: AccountName[]) => ({
		interval: 'month',
		period: '2026-10-01',
		asOf: AS_OF,
		...scopeOf(...chosen),
	});
	const COMPARED = {usual: '0.00', previous: '0.00', lastYear: null};
	const PAID_BEFORE = {spending: '0.00', usual: '100.00', previous: '100.00', lastYear: null};

	it('ranks the chosen accounts’ merchants through the late bank’s day, with the ones paid only before', async () => {
		const summary = await getSummary(RANKED);
		const ranking = await get<ScopedMerchantRanking>(RANKING, october(...RANKED));

		expect(ranking).toMatchObject({through: '2026-10-14', spending: '82.00', total: 2, scope: summary.scope});
		expect(ranking.merchants).toEqual([
			expect.objectContaining({
				name: 'Example Market',
				count: 2,
				spending: '42.00',
				...COMPARED,
				usual: '10.00',
				isNew: false,
			}),
			expect.objectContaining({name: 'Example Shop', count: 1, spending: '40.00', ...COMPARED, isNew: true}),
		]);
		expect(ranking.unspentMerchants).toEqual([
			expect.objectContaining({name: 'Example Rent', kind: 'MERCHANT', ...PAID_BEFORE}),
		]);

		const late = await get<ScopedMerchantRanking>(RANKING, october('late'));
		expect(late).toMatchObject({spending: '12.00', unspentMerchants: []});
		expect(late.merchants).toEqual([expect.objectContaining({name: 'Example Market', isNew: true})]);
	});

	it('adds up the chosen accounts’ tagged spending through the late bank’s day, with the tags used only before', async () => {
		const summary = await getSummary(RANKED);
		const tags = await get<ScopedTagSpending>(TAG_SPENDING, october(...RANKED));

		expect(tags).toMatchObject({through: '2026-10-14', tagged: '70.00', scope: summary.scope});
		expect(tags.tags).toEqual([
			expect.objectContaining({name: 'Trip', spending: '70.00', ...COMPARED, isNew: false}),
		]);
		expect(tags.unspentTags).toEqual([expect.objectContaining({name: 'Home', ...PAID_BEFORE})]);
		expect(await get<ScopedTagSpending>(TAG_SPENDING, october('late'))).toMatchObject({
			tagged: '0.00',
			tags: [],
			unspentTags: [],
		});
	});

	const PICKED: AccountName[] = ['current', 'late', 'new'];

	it('picks one-off purchases from the chosen accounts through the late bank’s day', async () => {
		const pace = await getPace(PICKED);
		const oneOffs = await get<ScopedOneOffPurchases>(ONE_OFFS, october(...PICKED));

		expect(oneOffs).toMatchObject({through: '2026-10-14', scope: pace.scope});
		expect(oneOffs.purchases.map(({amount, date}) => [date, euros(cents(amount))])).toEqual([
			['2026-10-06', '-40.00'],
			['2026-10-02', '-30.00'],
			['2026-10-10', '-12.00'],
		]);
		const late = await get<ScopedOneOffPurchases>(ONE_OFFS, october('late'));
		expect(late.purchases.map(({date}) => date)).toEqual(['2026-10-10']);
	});

	it('names what stands out in the chosen accounts through the late bank’s day', async () => {
		const pace = await getPace(PICKED);
		const standsOut = await get<ScopedStandsOut>(STANDS_OUT, {asOf: AS_OF, ...scopeOf(...PICKED)});

		expect(standsOut).toMatchObject({
			month: '2026-10',
			items: [
				{
					kind: 'CATEGORY_ABOVE',
					category: 'GROCERIES',
					spending: '12.00',
					usual: '0.00',
					through: '2026-10-14',
				},
				{kind: 'ONE_OFF', transaction: {date: '2026-10-06', displayDescription: 'Example Shop'}},
			],
			scope: pace.scope,
		});
	});

	it('gives the chosen accounts’ balances through the late bank’s day', async () => {
		const trend = await get<ScopedBankBalanceTrend>(BALANCE_TREND, {
			interval: 'month',
			from: '2026-10-01',
			to: AS_OF,
			asOf: AS_OF,
			...scopeOf('current', 'late'),
		});

		expect(trend.periods).toEqual([
			{
				start: '2026-10-01',
				end: '2026-10-14',
				complete: false,
				total: '1520.00',
				unknownBalances: 0,
				accounts: expect.arrayContaining([
					{id: ids.current, balance: '1020.00', ownBalance: '1020.00'},
					{id: ids.late, balance: '500.00', ownBalance: '500.00'},
				]),
			},
		]);
		expect(trend.periods[0].accounts).toHaveLength(2);
		expect(trend.scope).toEqual((await getCashFlow(['current', 'late'], {from: '2026-10-01', to: AS_OF})).scope);
	});

	async function recurringOwner() {
		const {agent: person, connection, bankAccount: first} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: first.id}, {transactionsFetchedThrough: AS_OF});
		const second = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		const late = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: '2026-10-14'});
		await fixtures.createTransactions(late, [bookedRow('2026-01-05', '-1.00')]);
		const paid = (name: string, day: string, amounts: string[]) =>
			amounts.map((amount, index) =>
				bookedRow(`2026-${String(index + 5).padStart(2, '0')}-${day}`, amount, {
					category: 'SERVICES',
					counterpartyName: name,
					description: null,
				}),
			);
		const scoped = (...chosen: Array<{id: string}>) => ({
			asOf: AS_OF,
			'scope[countThrough]': 'commonCoveredDay',
			'scope[bankAccountIds][]': chosen.map(({id}) => id),
		});
		return {person, connection, first, second, late, paid, scoped};
	}

	it('lists a recurring payment under the account its latest payment came from, counting this month through the last counted day', async () => {
		const {person, connection, first, second, late, paid, scoped} = await recurringOwner();
		const stream = paid('Example Stream', '08', Array<string>(6).fill('-12.00'));
		await fixtures.createTransactions(first, [
			...stream.slice(0, 3),
			...paid('Example Gym', '03', Array<string>(6).fill('-30.00')),
			...paid('Example Club', '16', [...Array<string>(5).fill('-12.00'), '-15.00']),
		]);
		await fixtures.createTransactions(second, stream.slice(3));
		const lists = (...chosen: Array<typeof first>) =>
			get<ScopedRecurringSeriesLists>(RECURRING, scoped(...chosen), person);

		const moved = await lists(second);
		expect(moved.expenses.series).toEqual([
			expect.objectContaining({name: 'Example Stream', transactionCount: 6, monthlyEquivalent: '12.00'}),
		]);
		expect(moved.expenses).toMatchObject({monthlyTotal: '12.00', thisMonth: {paid: '12.00'}});
		expect(moved.scope).toMatchObject({bankAccountIds: [second.id], from: '2026-10-01', through: AS_OF});
		expect((await lists(first)).expenses).toMatchObject({
			series: [{name: 'Example Gym'}, {name: 'Example Club'}],
			thisMonth: {paid: '45.00', remaining: '0.00'},
		});
		expect((await lists(first, second)).expenses.series.map(({name}) => name)).toEqual([
			'Example Gym',
			'Example Club',
			'Example Stream',
		]);

		const behind = await lists(first, late);
		expect(behind.scope).toMatchObject({from: '2026-10-01', through: '2026-10-14'});
		expect(behind.expenses.thisMonth).toEqual({month: '2026-10', paid: '30.00', remaining: '12.00'});
		const club = (lists: ScopedRecurringSeriesLists) =>
			lists.expenses.series.find(({name}) => name === 'Example Club');
		expect(club(await lists(first))).toMatchObject({latestAmount: '15.00', lastDate: '2026-10-16'});
		expect(club(behind)).toMatchObject({
			latestAmount: '12.00',
			monthlyEquivalent: '12.00',
			transactionCount: 5,
			lastDate: '2026-09-16',
			nextExpectedDate: '2026-10-16',
			status: 'ACTIVE',
			flags: [],
			thisMonth: {paid: [], due: [{date: '2026-10-16', amount: '12.00', late: false}]},
		});
		const september = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: '2026-09-30'});
		await fixtures.createTransactions(september, [bookedRow('2026-01-05', '-1.00')]);
		const uncounted = await lists(first, september);
		expect(uncounted.expenses.thisMonth).toEqual({month: '2026-10', paid: '0.00', remaining: '42.00'});
		expect(uncounted.expenses.series.map(({name, nextExpectedDate}) => [name, nextExpectedDate])).toEqual([
			['Example Gym', '2026-10-03'],
			['Example Club', '2026-10-16'],
		]);
		const midSeptember = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: '2026-09-15'});
		await fixtures.createTransactions(midSeptember, [bookedRow('2026-01-05', '-1.00')]);
		expect(club(await lists(first, midSeptember))).toMatchObject({lastDate: '2026-08-16', transactionCount: 4});
	});

	it('sums the recurring payments of the chosen accounts and lists the next ones, through the last counted day', async () => {
		const {person, first, second, late, paid, scoped} = await recurringOwner();
		const stream = paid('Example Stream', '08', Array<string>(6).fill('-12.00'));
		await fixtures.createTransactions(first, [
			...stream.slice(0, 3),
			...paid('Example Gym', '03', Array<string>(6).fill('-30.00')),
			...paid('Example Club', '16', [...Array<string>(5).fill('-12.00'), '-15.00']),
		]);
		await fixtures.createTransactions(second, stream.slice(3));

		expect(await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scoped(first, late), person)).toMatchObject({
			expenseMonthlyTotal: '42.00',
			expenseThisMonth: {month: '2026-10', paid: '30.00', remaining: '12.00'},
			upcoming: [
				{name: 'Example Club', nextExpectedDate: '2026-10-16'},
				{name: 'Example Gym', nextExpectedDate: '2026-11-03'},
			],
			scope: {from: '2026-10-01', through: '2026-10-14'},
		});
		expect(
			(await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scoped(first), person)).upcoming,
		).toMatchObject([
			{name: 'Example Gym', nextExpectedDate: '2026-11-03'},
			{name: 'Example Club', nextExpectedDate: '2026-11-16'},
		]);

		expect(await get<ScopedRecurringSummary>(`${RECURRING}/summary`, scoped(second), person)).toMatchObject({
			expenseMonthlyTotal: '12.00',
			upcoming: [{name: 'Example Stream'}],
			scope: {bankAccountIds: [second.id], from: '2026-10-01', through: AS_OF},
		});
	});

	it('expects the payments of the series counted under the chosen accounts, through the last day they all cover', async () => {
		const {person, first, second, late, paid, scoped} = await recurringOwner();
		const stream = paid('Example Stream', '08', Array<string>(6).fill('-12.00'));
		await fixtures.createTransactions(first, [
			...stream.slice(0, 3),
			...paid('Example Gym', '03', Array<string>(6).fill('-30.00')),
			...paid('Example Club', '16', [...Array<string>(5).fill('-12.00'), '-15.00']),
		]);
		await fixtures.createTransactions(second, stream.slice(3));
		const expected = async (chosen: Array<typeof first>, asOf = AS_OF) => {
			const answer = await get<ScopedRecurringExpectedPayments>(
				`${RECURRING}/expected`,
				{...scoped(...chosen), asOf, from: asOf, to: '2026-12-17'},
				person,
			);
			return {payments: answer.payments.map(({date, series}) => [date, series.name]), scope: answer.scope};
		};
		expect(await expected([second])).toMatchObject({
			payments: [
				['2026-11-08', 'Example Stream'],
				['2026-12-08', 'Example Stream'],
			],
			scope: {bankAccountIds: [second.id], from: null, through: AS_OF},
		});
		const lateExpected = {
			payments: [
				['2026-11-03', 'Example Gym'],
				['2026-11-16', 'Example Club'],
				['2026-12-03', 'Example Gym'],
				['2026-12-16', 'Example Club'],
			],
			scope: {
				from: null,
				through: '2026-10-14',
				heldBackBy: [{bankAccountId: late.id, coveredThrough: '2026-10-14'}],
			},
		};
		expect(await expected([first, late])).toMatchObject(lateExpected);
		expect(await expected([first, late], '2026-11-15')).toMatchObject({
			payments: [
				['2026-11-16', 'Example Club'],
				['2026-12-03', 'Example Gym'],
				['2026-12-16', 'Example Club'],
			],
			scope: lateExpected.scope,
		});
	});

	it('expects no payments for chosen accounts without a covered day', async () => {
		const {person, connection, paid, scoped} = await recurringOwner();
		const unsynced = await fixtures.createBankAccount(connection);
		await fixtures.createTransactions(unsynced, paid('Example Lessons', '20', Array<string>(6).fill('-25.00')));

		const answer = await get<ScopedRecurringExpectedPayments>(
			`${RECURRING}/expected`,
			{...scoped(unsynced), from: AS_OF, to: '2026-12-17'},
			person,
		);
		expect(answer).toMatchObject({
			payments: [],
			expenseTotal: '0.00',
			scope: {bankAccountIds: [unsynced.id], through: null},
		});
	});

	it('keeps the billing day of a recurring payment that moved accounts, through the last counted day', async () => {
		const {person, first, second, late, scoped} = await recurringOwner();
		const power = (date: string) =>
			bookedRow(date, '-40.00', {category: 'SERVICES', counterpartyName: 'Example Power', description: null});
		await fixtures.createTransactions(first, ['2026-05-03', '2026-06-03', '2026-07-03'].map(power));
		await fixtures.createTransactions(second, ['2026-08-16', '2026-09-16', '2026-10-16'].map(power));
		const series = async (...chosen: Array<typeof first>) => {
			const {expenses} = await get<ScopedRecurringSeriesLists>(RECURRING, scoped(...chosen), person);
			return {month: expenses.thisMonth, series: expenses.series.find(({name}) => name === 'Example Power')};
		};

		expect(await series(second)).toMatchObject({
			month: {paid: '40.00', remaining: '0.00'},
			series: {transactionCount: 6, anchorDay: 16, nextExpectedDate: '2026-11-16'},
		});
		expect(await series(second, late)).toMatchObject({
			month: {paid: '0.00', remaining: '40.00'},
			series: {
				transactionCount: 5,
				lastDate: '2026-09-16',
				anchorDay: 16,
				nextExpectedDate: '2026-10-16',
				monthlyEquivalent: '40.00',
				status: 'ACTIVE',
				flags: [],
				thisMonth: {paid: [], due: [{date: '2026-10-16', amount: '40.00', late: false}]},
			},
		});
	});

	it('expects next month’s payment made early after the last counted day', async () => {
		const {person, first, late, paid, scoped} = await recurringOwner();
		const asOf = '2026-10-31';
		await fixtures.bankAccounts.update({id: first.id}, {transactionsFetchedThrough: asOf});
		await fixtures.createTransactions(first, [
			...paid('Example Hosting', '02', Array<string>(6).fill('-5.00')),
			bookedRow('2026-10-29', '-5.00', {
				category: 'SERVICES',
				counterpartyName: 'Example Hosting',
				description: null,
			}),
		]);
		const hosting = async (...chosen: Array<typeof first>) =>
			(
				await get<ScopedRecurringSeriesLists>(RECURRING, {...scoped(...chosen), asOf}, person)
			).expenses.series.find(({name}) => name === 'Example Hosting');

		expect(await hosting(first)).toMatchObject({
			nextExpectedDate: '2026-12-02',
			nextMonth: {paid: [{date: '2026-10-29', amount: '5.00'}], due: []},
		});
		expect(await hosting(first, late)).toMatchObject({
			nextExpectedDate: '2026-11-02',
			nextMonth: {paid: [], due: [{date: '2026-11-02', amount: '5.00', late: false}]},
		});
	});

	it('names the chosen accounts’ recurring price rises and new recurring payments through the last counted day', async () => {
		const {person, first, late, paid, scoped} = await recurringOwner();
		const asOf = '2026-10-31';
		await fixtures.bankAccounts.update({id: first.id}, {transactionsFetchedThrough: asOf});
		await fixtures.createTransactions(first, [
			...paid('Example Stream', '16', [...Array<string>(4).fill('-10.00'), '-11.50', '-13.00']),
			...['2026-10-15', '2026-10-22', '2026-10-29'].map((date) =>
				bookedRow(date, '-7.50', {category: 'SERVICES', counterpartyName: 'Example Boxes', description: null}),
			),
		]);
		const recurringLines = async (...chosen: Array<typeof first>) =>
			(await get<ScopedStandsOut>(STANDS_OUT, {...scoped(...chosen), asOf}, person)).items.filter(
				(item) => 'series' in item,
			);

		expect(await recurringLines(first)).toMatchObject([
			{kind: 'PRICE_RISE', series: {name: 'Example Stream', latestAmount: '13.00'}, amount: '13.00'},
			{kind: 'NEW_SERIES', series: {name: 'Example Boxes'}},
		]);
		expect(await recurringLines(first, late)).toMatchObject([
			{
				kind: 'PRICE_RISE',
				series: {name: 'Example Stream', latestAmount: '11.50'},
				priceChange: {amount: '1.50', since: '2026-09-16'},
				amount: '11.50',
			},
		]);
	});

	it('counts every shown account on both sides of a statement gap, names its days and compares nothing', async () => {
		const {summary, pace, breakdown} = await reconcile([], {
			spending: '107.00',
			income: '2000.00',
			through: '2026-10-14',
			pages: 2,
		});
		const missingDays = [{bankAccountId: ids.gapped, from: '2026-10-05', to: '2026-10-07'}];

		expect(summary.scope.missingDays).toEqual(missingDays);
		expect(summary.scope.bankAccountIds).not.toContain(ids.hidden);
		expect(summary.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(summary.categories.map(({baselineAverage}) => baselineAverage)).toEqual([null, null]);
		expect(pace.usual).toBeNull();
		expect(pace.uncovered).toEqual([
			{from: 5, to: 7},
			{from: 15, to: 17},
		]);
		expect(breakdown.scope.missingDays).toEqual(missingDays);
	});

	it('takes usual from the one chosen account and says how many amounts have no exchange rate', async () => {
		const {summary, pace, breakdown, incomeBreakdown, cashFlow, periodSpending} = await reconcile(['current'], {
			spending: '50.00',
			income: '2000.00',
			through: '2026-10-18',
			pages: 1,
		});
		const everyRow = await getBreakdown(['current'], undefined, 'allCategories');
		const excluded = {missingBaseAmount: 1};

		expect(summary.baseline).toMatchObject({months: USUAL_MONTHS, spendingByThrough: '100.00'});
		expect(pace.usual).toMatchObject({month: '150.00'});
		expect(summary.excluded).toEqual({missingBaseAmount: 2});
		expect(pace.excluded).toEqual({missingBaseAmount: 2});
		expect(periodSpending.excluded).toEqual(excluded);
		expect(
			breakdown.periods.map(({start, complete, excluded: left}) => ({start, complete, excluded: left})),
		).toEqual([
			{start: '2026-08-01', complete: true, excluded: {missingBaseAmount: 0}},
			{start: '2026-09-01', complete: true, excluded: {missingBaseAmount: 0}},
			{start: '2026-10-01', complete: false, excluded},
		]);
		expect(everyRow.periods.at(-1)!.excluded).toEqual({missingBaseAmount: 2});
		expect(cashFlow.periods.map(({excluded: left}) => left.missingBaseAmount)).toEqual([0, 0, 2]);

		const endsToday = await getBreakdown(['current'], {from: '2026-09-01', to: '2026-09-30'});
		expect(endsToday.periods).toMatchObject([{end: '2026-09-30', complete: false, total: '150.00'}]);
		expect(incomeBreakdown.periods.at(-1)!.excluded).toEqual(excluded);
	});

	it.each<[string, AccountName[], Expected, string]>([
		['the late bank', ['late'], {spending: '12.00', income: '0.00', through: '2026-10-14', pages: 1}, '2026-01-02'],
		[
			'the new and the gapped account',
			['new', 'gapped'],
			{spending: '60.00', income: '0.00', through: '2026-10-18', pages: 1},
			'2026-01-04',
		],
	])('gives the same total and first day as its transactions for %s', async (_name, names, expected, firstDate) => {
		const {periodSpending} = await reconcile(names, expected);

		expect(periodSpending.firstDate).toBe(firstDate);
	});

	it('takes an account id in either case and counts it once', async () => {
		const query = {asOf: AS_OF, ...scopeOf('late'), 'scope[bankAccountIds][]': [ids.late.toUpperCase(), ids.late]};

		expect((await get<ScopedSpendingPace>(PACE, query)).scope.bankAccountIds).toEqual([ids.late]);
	});

	it('leaves a period after the last day the accounts all cover unknown and names the late account', async () => {
		const asOf = '2026-11-03';
		const names: AccountName[] = ['current', 'late'];
		const summary = await getSummary(names, '2026-11', asOf);
		const pace = await getPace(names, asOf);
		const breakdown = await getBreakdown(names, {from: '2026-10-01', to: asOf});
		const list = await listAll(names, {from: '2026-11-01'}, asOf);
		const heldBackBy = [{bankAccountId: ids.late, coveredThrough: '2026-10-14'}];

		expect(summary).toMatchObject({
			through: null,
			totals: NO_TOTALS,
			baseline: {months: [], spendingByThrough: null},
			categories: [],
			scope: {from: '2026-11-01', through: null, heldBackBy},
		});
		expect(pace).toMatchObject({spending: null, income: null, daily: [], scope: {through: null, heldBackBy}});
		expect(breakdown.periods).toEqual([
			expect.objectContaining({start: '2026-10-01', end: '2026-10-14', complete: false, total: '42.00'}),
			{start: '2026-11-01', end: asOf, complete: false, total: null, parts: [], excluded: {missingBaseAmount: 0}},
		]);
		expect(list).toMatchObject({rows: [], scope: {through: null, heldBackBy}});
		expect(await getPeriodSpending(names, '2026-11-01', asOf)).toMatchObject({
			through: null,
			total: {spending: null, usual: null, previous: null, lastYear: null},
			categories: [],
			scope: summary.scope,
		});
	});

	it('compares a period without a counted day with nothing, though the one before is complete', async () => {
		const {agent: person, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-09-01', transactionsFetchedThrough: '2026-10-31'},
		);
		await fixtures.createTransactions(bankAccount, [bookedRow('2026-10-05', '-10.00')]);
		const november = {asOf: '2026-11-10', ...scopeOf(), 'scope[interval]': 'month', 'scope[period]': '2026-11-01'};

		const pace = await get<ScopedSpendingPace>(PACE, november, person);
		const summary = await get<ScopedBankTransactionSummary>(SUMMARY, november, person);
		expect(pace).toMatchObject({spending: null, comparisons: {previous: null, lastYear: null}});
		expect(summary).toMatchObject({through: null, comparisons: {previous: null, lastYear: null}});
	});

	it('counts through the newest covered day when every chosen account is out of date', async () => {
		const august = await getSummary(['stale'], '2026-08');
		const october = await getSummary(['stale']);
		const outOfDate = [{bankAccountId: ids.stale, coveredThrough: '2026-08-20'}];

		expect(august).toMatchObject({through: '2026-08-20', totals: {spending: '0.00'}, scope: {outOfDate}});
		expect(october).toMatchObject({through: null, totals: NO_TOTALS, scope: {outOfDate, heldBackBy: outOfDate}});
	});

	const summaryOf = (person: TestAgent, month: string, asOf = AS_OF) => getSummary([], month, asOf, person);
	const paceOf = (person: TestAgent, asOf = AS_OF) => getPace([], asOf, person);
	const breakdownOf = (person: TestAgent, from: string, to: string, by = 'category', asOf = AS_OF) =>
		getBreakdown([], {from, to}, by, {asOf, person});
	const listOf = async (person: TestAgent, from: string, to: string, asOf = AS_OF) => {
		const query = {asOf, ...scopeOf(), filter: {date: {from, to}}, pagination: {pageSize: 50}};
		return (await get<ScopedBankTransactionsResponse>(LIST, query, person)).transactions;
	};
	const totalOf = ({periods}: ScopedBankTransactionBreakdown) =>
		euros(periods.reduce((total, period) => total + cents(period.total ?? '0'), 0));

	it('counts what is stored on days without coverage inside the range, and calls an account new while a compared month is older', async () => {
		const {agent: person, connection, bankAccount: stopped} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(
			{id: stopped.id},
			{syncCoveredFrom: '2026-05-01', transactionsFetchedThrough: '2026-06-20'},
		);
		const started = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		await fixtures.createTransactions(stopped, [
			bookedRow('2026-06-05', '-10.00'),
			bookedRow('2026-06-25', '-4.00'),
			bookedRow('2026-07-03', '-2.00'),
		]);
		await fixtures.createTransactions(started, [bookedRow('2026-08-01', '-6.00')]);

		const wide = await breakdownOf(person, '2026-04-01', '2026-08-31');
		expect(wide.periods).toMatchObject([
			{start: '2026-04-01', end: '2026-04-30', complete: false, total: null, parts: []},
			{start: '2026-05-01', end: '2026-05-31', complete: true, total: '0.00', parts: []},
			{start: '2026-06-01', end: '2026-06-30', complete: true, total: '14.00'},
			{start: '2026-07-01', end: '2026-07-31', complete: true, total: '2.00'},
			{start: '2026-08-01', end: '2026-08-31', complete: true, total: '6.00'},
		]);
		expect(totalOf(wide)).toBe('22.00');
		expect(spent(await listOf(person, '2026-04-01', '2026-08-31'))).toBe('22.00');

		for (const [month, lastDay, spending] of [
			['2026-04', '30', null],
			['2026-06', '30', '14.00'],
			['2026-07', '31', '2.00'],
		] as const) {
			const range = [`${month}-01`, `${month}-${lastDay}`] as const;
			const summary = await summaryOf(person, month);
			const alone = await breakdownOf(person, ...range);

			expect(summary.totals.spending).toBe(spending);
			expect(alone.periods).toEqual(wide.periods.filter(({start}) => start === range[0]));
			expect(alone.periods[0].total).toBe(spending);
			expect(spent(await listOf(person, ...range))).toBe(spending ?? '0.00');
			expect(alone.scope).toEqual(summary.scope);
			expect(summary.scope).toMatchObject({through: range[1], missingDays: []});
		}
		expect(await summaryOf(person, '2026-04')).toMatchObject({
			through: null,
			totals: NO_TOTALS,
			daily: [],
			baseline: {months: [], daily: [], spendingByThrough: null},
			categories: [],
		});

		const asOf = '2026-06-30';
		const pace = await paceOf(person, asOf);
		const running = await breakdownOf(person, '2026-06-01', asOf, 'category', asOf);
		expect(pace).toMatchObject({spending: '10.00', scope: {through: '2026-06-20'}});
		expect((await summaryOf(person, '2026-06', asOf)).totals.spending).toBe('10.00');
		expect(running.periods).toMatchObject([{end: '2026-06-20', complete: false, total: '10.00'}]);
		expect(spent(await listOf(person, '2026-06-01', asOf, asOf))).toBe('10.00');

		const halfAugust = await breakdownOf(person, '2026-08-01', '2026-08-15');
		expect(halfAugust.periods).toMatchObject([{end: '2026-08-15', complete: false, total: '6.00'}]);

		const newAccounts = [{bankAccountId: started.id, coveredFrom: '2026-08-01'}];
		const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
		expect(await summaryOf(person, '2026-10')).toMatchObject({
			baseline: {months, spendingByThrough: '3.60'},
			scope: {newAccounts},
		});
		expect(await paceOf(person)).toMatchObject({usual: {months, month: '4.40'}, scope: {newAccounts}});
	});

	it('gives June one figure in every read, on its last day and inside June to August later', async () => {
		const {agent: person, connection, bankAccount: current} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const coverage = {syncCoveredFrom: '2026-01-01', transactionsFetchedThrough: AS_OF};
		await fixtures.bankAccounts.update({id: current.id}, coverage);
		const stopped = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: '2026-05-10'});
		await fixtures.createTransactions(current, [
			bookedRow('2026-06-05', '-10.00'),
			bookedRow('2026-07-03', '-2.00'),
		]);
		await fixtures.createTransactions(stopped, [bookedRow('2026-06-25', '-4.00')]);
		const june = ['2026-06-01', '2026-06-30'] as const;

		const pace = await paceOf(person, june[1]);
		expect(pace).toMatchObject({spending: '14.00', scope: {through: june[1]}});
		for (const asOf of [june[1], AS_OF]) {
			expect((await summaryOf(person, '2026-06', asOf)).totals.spending).toBe('14.00');
			expect((await breakdownOf(person, ...june, 'category', asOf)).periods[0].total).toBe('14.00');
			expect(spent(await listOf(person, ...june, asOf))).toBe('14.00');
		}
		const wide = await breakdownOf(person, june[0], '2026-08-31');
		expect(wide.periods.map(({total}) => total)).toEqual(['14.00', '2.00', '0.00']);
		const listed = await listOf(person, june[0], '2026-08-31');
		expect(spent(listed.filter(({date}) => date?.startsWith('2026-06')))).toBe('14.00');
	});

	it('knows a month without a covered day from any transaction the list gives for it', async () => {
		const {agent: person, connection, bankAccount: partial} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: partial.id}, {transactionsFetchedThrough: '2026-02-20'});
		const started = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		await fixtures.createTransactions(partial, [
			bookedRow('2026-02-01', '-10.00'),
			bookedRow('2026-03-10', '40.00', {category: 'INCOME'}),
			bookedRow('2026-04-10', '-7.00', {currency: 'USD', amountInBaseCurrency: null}),
			bookedRow('2026-05-10', '-50.00', {category: 'TRANSFER_OUT', ownTransferEvidence: 'IBAN'}),
			bookedRow('2026-06-10', '-3.00', {leftOutOfTotals: true}),
			bookedRow('2026-07-10', '9.00', {category: null, financialEventType: 'CURRENCY_EXCHANGE'}),
			bookedRow('2026-09-10', '-25.00'),
		]);
		await fixtures.createTransactions(started, [bookedRow('2026-10-01', '-6.00')]);
		const monthly = {
			'2026-02': {spending: '10.00', income: '0.00', net: '-10.00', ownTransfers: '0.00'},
			'2026-03': {spending: '0.00', income: '40.00', net: '40.00', ownTransfers: '0.00'},
			'2026-04': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-05': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '50.00'},
			'2026-06': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-07': {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
			'2026-08': NO_TOTALS,
			'2026-09': {spending: '25.00', income: '0.00', net: '-25.00', ownTransfers: '0.00'},
			'2026-10': {spending: '6.00', income: '0.00', net: '-6.00', ownTransfers: '0.00'},
		};

		const breakdown = await breakdownOf(person, '2026-02-01', AS_OF);
		const incomeBreakdown = await breakdownOf(person, '2026-02-01', AS_OF, 'source');
		const everyRow = await breakdownOf(person, '2026-02-01', AS_OF, 'allCategories');
		const listed = await listOf(person, '2026-02-01', AS_OF);
		const cashFlow = await get<ScopedBankTransactionCashFlow>(
			CASH_FLOW,
			{interval: 'month', from: '2026-02-01', to: AS_OF, asOf: AS_OF, ...scopeOf()},
			person,
		);

		expect(cashFlow.periods.map(({spending, income, net}) => ({spending, income, net}))).toEqual(
			Object.values(monthly).map(({spending, income, net}) => ({spending, income, net})),
		);
		for (const [month, totals] of Object.entries(monthly)) {
			expect((await summaryOf(person, month)).totals).toEqual(totals);
		}
		expect(breakdown.periods.map(({total}) => total)).toEqual(Object.values(monthly).map(({spending}) => spending));
		expect(incomeBreakdown.periods.map(({total}) => total)).toEqual(
			Object.values(monthly).map(({income}) => income),
		);
		expect(everyRow.periods.map(({total}) => total)).toEqual([
			'-10.00',
			'40.00',
			'0.00',
			'-50.00',
			'-3.00',
			'0.00',
			null,
			'-25.00',
			'-6.00',
		]);
		expect(breakdown.periods.map(({complete}) => complete)).toEqual([
			...Array<boolean>(6).fill(true),
			false,
			true,
			false,
		]);
		expect(breakdown.periods.map(({excluded}) => excluded.missingBaseAmount)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0]);
		expect(new Set(listed.map(({date}) => date?.slice(0, 7)))).toEqual(
			new Set(Object.keys(monthly).filter((month) => month !== '2026-08')),
		);

		const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-09'];
		expect(await summaryOf(person, '2026-10')).toMatchObject({baseline: {months, spendingByThrough: '4.17'}});
		expect(await paceOf(person)).toMatchObject({usual: {months, month: '4.17'}});
		expect(await getPeriodSpending([], '2026-10-01', AS_OF, person)).toMatchObject({
			comparisons: {usual: {periods: months.map((month) => `${month}-01`)}},
			total: {spending: '6.00'},
		});
	});

	it.each([
		['with a scope', () => scopeOf()],
		['without a scope', () => ({})],
	])(
		'totals only the rows of the month asked for while too few earlier months are known, %s',
		async (_name, scope) => {
			const {
				agent: person,
				connection,
				bankAccount: stopped,
			} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(
				{id: stopped.id},
				{syncCoveredFrom: '2026-01-01', transactionsFetchedThrough: '2026-01-31'},
			);
			const started = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
			await fixtures.createTransactions(stopped, [bookedRow('2026-01-05', '-10.00')]);
			await fixtures.createTransactions(started, [bookedRow('2026-10-01', '-6.00')]);
			const log = jest.spyOn(app.get(DataSource).logger, 'logQuery');

			try {
				const summary = await get<object>(SUMMARY, {month: '2026-10', asOf: AS_OF, ...scope()}, person);
				const pace = await get<object>(PACE, {asOf: AS_OF, ...scope()}, person);

				expect(summary).toMatchObject({totals: {spending: '6.00'}, baseline: {months: []}});
				expect(pace).toMatchObject({spending: '6.00', usual: null});
				const firstDays = log.mock.calls
					.filter(([sql]) => sql.includes('AS "flow"'))
					.map(
						([, parameters]) =>
							(parameters as unknown[])
								.filter((value) => /^\d{4}-\d\d-\d\d$/.test(String(value)))
								.sort()[0],
					);
				expect(firstDays).toEqual(['2026-10-01', '2026-10-01']);
			} finally {
				log.mockRestore();
			}
		},
	);

	it.each([
		[SUMMARY, {month: '2026-10', asOf: AS_OF}, {baseline: {months: [], spendingByThrough: null}}],
		[PACE, {asOf: AS_OF}, {usual: null}],
	])(
		'compares nothing in %s when a month’s only transaction is deleted during the request',
		async (path, query, expected) => {
			const {
				agent: person,
				connection,
				bankAccount: stopped,
			} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(
				{id: stopped.id},
				{syncCoveredFrom: '2026-06-20', transactionsFetchedThrough: '2026-06-25'},
			);
			const started = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
			const [only] = await fixtures.createTransactions(stopped, [bookedRow('2026-07-05', '-10.00')]);
			await fixtures.createTransactions(started, [bookedRow('2026-09-01', '-6.00')]);
			const service = app.get(ReportScopeService);
			const findUsualPeriods = service.findUsualPeriods.bind(service);
			const usualPeriods = jest.spyOn(service, 'findUsualPeriods').mockImplementation(async (...args) => {
				const found = await findUsualPeriods(...args);
				expect(found).toEqual(['2026-07-01', '2026-09-01']);
				await fixtures.transactions.delete(only.id);
				return found;
			});

			try {
				expect(await get<object>(path, {...query, ...scopeOf()}, person)).toMatchObject(expected);
			} finally {
				usualPeriods.mockRestore();
			}
		},
	);

	it('totals a merchant’s history from one reading when its only payment in a period is deleted during the request', async () => {
		const {agent: person, connection, bankAccount: stopped} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(
			{id: stopped.id},
			{syncCoveredFrom: '2026-06-20', transactionsFetchedThrough: '2026-06-25'},
		);
		const started = await fixtures.createBankAccount(connection, {transactionsFetchedThrough: AS_OF});
		const [only] = await fixtures.createTransactions(stopped, [
			bookedRow('2026-07-05', '-10.00', merchant('Example Market')),
		]);
		await fixtures.createTransactions(started, [bookedRow('2026-09-01', '-6.00', merchant('Example Market'))]);
		const service = app.get(ReportScopeService);
		const findStoredPeriods = service.findStoredPeriods.bind(service);
		const stored = jest.spyOn(service, 'findStoredPeriods').mockImplementation(async (...args) => {
			await fixtures.transactions.delete(only.id);
			return findStoredPeriods(...args);
		});

		try {
			const history = await get<ScopedMerchantGroupPeriods>(
				`/merchants/k_${md5('example market')}/periods`,
				{interval: 'month', from: '2026-07-01', to: '2026-07-31', asOf: AS_OF, ...scopeOf()},
				person,
			);
			expect(history.periods).toEqual([
				{start: '2026-07-01', end: '2026-07-31', complete: true, spent: '10.00', received: '0.00', count: 1},
			]);
		} finally {
			stored.mockRestore();
		}
	});

	it.each([
		['its existence', () => app.get(MerchantSpendingService), 'groupExists'],
		['the accounts’ coverage', () => app.get(DataCoverageService), 'findCovered'],
	] as const)(
		'totals a merchant’s history from one reading when its only payment is deleted right after %s is read',
		async (_read, service, method) => {
			const {agent: person, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(
				{id: bankAccount.id},
				{syncCoveredFrom: '2026-09-01', transactionsFetchedThrough: AS_OF},
			);
			const [payment] = await fixtures.createTransactions(bankAccount, [
				bookedRow('2026-10-03', '-10.00', merchant('Example Market')),
			]);
			const target = service() as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
			const original = target[method].bind(target);
			const read = jest.spyOn(target, method).mockImplementation(async (...args: unknown[]) => {
				const found = await original(...args);
				await fixtures.transactions.delete(payment.id);
				return found;
			});

			try {
				const history = await get<ScopedMerchantGroupPeriods>(
					`/merchants/k_${md5('example market')}/periods`,
					{interval: 'month', from: '2026-10-01', to: '2026-10-05', asOf: AS_OF, ...scopeOf()},
					person,
				);
				expect(history.periods).toMatchObject([
					{start: '2026-10-01', end: '2026-10-05', spent: '10.00', count: 1},
				]);
			} finally {
				read.mockRestore();
			}
		},
	);

	it('answers every requested period for an account with coverage and no transactions', async () => {
		const {agent: person, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-09-01', transactionsFetchedThrough: '2026-09-30'},
		);

		expect(await breakdownOf(person, '2026-08-01', AS_OF)).toMatchObject({
			periods: [
				{start: '2026-08-01', complete: false, total: null},
				{start: '2026-09-01', complete: true, total: '0.00'},
				{start: '2026-10-01', complete: false, total: null},
			],
			scope: {heldBackBy: [{bankAccountId: bankAccount.id, coveredThrough: '2026-09-30'}]},
		});
	});

	it('lists the scope’s rows from the first one when the filter names no dates', async () => {
		const {rows, scope} = await listAll(['late', 'new']);

		expect(rows.map(({date}) => date)).toEqual(['2026-10-10', '2026-10-06', '2026-01-02']);
		expect(scope).toMatchObject({from: null, through: '2026-10-14', newAccounts: []});
	});

	const RULE = 'scope[countThrough]=commonCoveredDay';
	const refused: Array<[input: string, query: () => string, status: number, message?: string]> = [
		['an empty selection', () => `${RULE}&scope[bankAccountIds]=`, 400],
		['a selection of one empty id', () => `${RULE}&scope[bankAccountIds][]=`, 400],
		['accounts without a counting rule', () => `scope[bankAccountIds][]=${ids.current}`, 400],
		['an empty scope', () => 'scope=', 400],
		['a list of scopes', () => 'scope[0][countThrough]=commonCoveredDay', 400],
		[
			'another owner’s account',
			() => `${RULE}&scope[bankAccountIds][]=${ids.current}&scope[bankAccountIds][]=${strangerAccountId}`,
			404,
			BANKING_ACCOUNT_NOT_FOUND,
		],
		[
			'a hidden account',
			() => `${RULE}&scope[bankAccountIds][]=${ids.current}&scope[bankAccountIds][]=${ids.hidden}`,
			400,
			REPORT_HIDDEN_ACCOUNT,
		],
	];
	it.each(
		[
			['summary', `${SUMMARY}?month=2026-10&asOf=${AS_OF}`],
			['spending pace', `${PACE}?asOf=${AS_OF}`],
			['breakdown', `${BREAKDOWN}?interval=month&by=category&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
			['transaction list', `${LIST}?asOf=${AS_OF}`],
			['cash flow', `${CASH_FLOW}?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
			['balance trend', `${BALANCE_TREND}?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`],
			['period spending', `${PERIOD_SPENDING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
			['merchant ranking', `${RANKING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
			[
				'merchant history',
				`/merchants/k_${md5('example market')}/periods?interval=month&from=2026-10-01&to=${AS_OF}&asOf=${AS_OF}`,
			],
			['tag spending', `${TAG_SPENDING}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
			['stands out', `${STANDS_OUT}?asOf=${AS_OF}`],
			['one-off purchases', `${ONE_OFFS}?interval=month&period=2026-10-01&asOf=${AS_OF}`],
			['recurring payments', `${RECURRING}?asOf=${AS_OF}`],
			['recurring summary', `${RECURRING}/summary?asOf=${AS_OF}`],
			['expected recurring payments', `${RECURRING}/expected?asOf=${AS_OF}&from=${AS_OF}&to=2026-11-30`],
		].flatMap(([read, url]) =>
			refused.map(([input, query, status, message]) => ({read, input, url, query, status, message})),
		),
	)('refuses $input for the $read', async ({url, query, status, message}) => {
		const {body} = await agent.get(`${url}&${query()}`).expect(status);

		if (message) expect(body.message).toBe(message);
	});

	it('needs the date with a scoped list', async () => {
		await agent.get(LIST).query(scopeOf()).expect(400);
	});

	it('answers without a scope through the newest day any account covers', async () => {
		const summary = await get<ScopedBankTransactionSummary & {scope?: ReportScope}>(SUMMARY, {
			month: '2026-10',
			asOf: AS_OF,
		});
		const pace = await get<object>(PACE, {asOf: AS_OF});
		const breakdown = await get<ScopedBankTransactionBreakdown>(BREAKDOWN, {
			interval: 'month',
			by: 'category',
			from: '2026-10-01',
			to: AS_OF,
			asOf: AS_OF,
		});
		const list = await get<object>(LIST, {asOf: AS_OF, pagination: {pageSize: 5}});

		expect(summary).toMatchObject({
			through: AS_OF,
			totals: {spending: '127.00', income: '2000.00', net: '1873.00', ownTransfers: '0.00'},
			excluded: {missingBaseAmount: 2},
			baseline: {months: USUAL_MONTHS, spendingByThrough: '110.00'},
		});
		expect(Object.keys(summary).sort()).toEqual(
			[
				'baseCurrency',
				'baseline',
				'categories',
				'daily',
				'daysInMonth',
				'excluded',
				'month',
				'through',
				'totals',
			].sort(),
		);
		expect(Object.keys(pace).sort()).toEqual(
			[
				'baseCurrency',
				'daily',
				'daysInMonth',
				'income',
				'lastCoveredDay',
				'month',
				'spending',
				'uncovered',
				'usual',
			].sort(),
		);
		expect(pace).toMatchObject({lastCoveredDay: AS_OF, spending: '127.00', uncovered: []});
		expect(breakdown).toEqual({
			baseCurrency: 'EUR',
			interval: 'month',
			by: 'category',
			periods: [
				{
					start: '2026-10-01',
					end: AS_OF,
					complete: false,
					total: '127.00',
					parts: [
						{key: 'SHOPPING', label: 'SHOPPING', amount: '115.00', count: 6},
						{key: 'GROCERIES', label: 'GROCERIES', amount: '12.00', count: 1},
					],
				},
			],
		});
		expect(Object.keys(list).sort()).toEqual(['total', 'transactions']);
		expect(list).toMatchObject({total: 28});

		const october = {interval: 'month', from: '2026-10-01', to: AS_OF, asOf: AS_OF};
		const period = {interval: 'month', period: '2026-10-01', asOf: AS_OF};
		const cashFlow = await get<{periods: object[]}>(CASH_FLOW, october);
		expect(cashFlow.periods).toEqual([
			{
				start: '2026-10-01',
				end: AS_OF,
				complete: false,
				covered: 'part',
				spending: '127.00',
				income: '2000.00',
				net: '1873.00',
			},
		]);
		expect(await get<object>(PERIOD_SPENDING, period)).toMatchObject({
			through: AS_OF,
			total: {spending: '127.00', usual: '110.00'},
		});
		const answers = await Promise.all(
			[
				[BALANCE_TREND, october],
				[PERIOD_SPENDING, period],
				[RANKING, period],
				[TAG_SPENDING, period],
				[STANDS_OUT, {asOf: AS_OF}],
				[ONE_OFFS, period],
				[RECURRING, {asOf: AS_OF}],
				[`${RECURRING}/summary`, {asOf: AS_OF}],
				[`${RECURRING}/expected`, {asOf: AS_OF, from: AS_OF, to: '2026-11-30'}],
			].map(([path, query]) => get<object>(path as string, query as object)),
		);
		for (const answer of answers) {
			expect(Object.keys(answer)).not.toEqual(
				expect.arrayContaining([expect.stringMatching(/^(scope|excluded|unspentMerchants|unspentTags)$/)]),
			);
		}
	});
});
