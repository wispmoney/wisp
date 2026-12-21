import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {BankBalanceTrend, BankTransactionReviewCounts, PeriodCoverage} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {formatCents, parseCents} from '@modules/banking/summary/bank-transaction-summary';

import {BankingFixtures, CURRENCY_EXCHANGE_EVENT, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const SUMMARY = '/bank-transactions/summary';
const CASH_FLOW = '/bank-transactions/cash-flow';
const OCTOBER = {month: '2026-10', asOf: '2026-10-18'};

describe('BankTransactionSummary', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let owner: Account;
	let otherOwner: Account;
	let ownerAgent: TestAgent;
	let otherAgent: TestAgent;
	let ownerBankAccount: BankAccount;
	let otherBankAccount: BankAccount;

	async function removeConnections() {
		await fixtures.connections
			.createQueryBuilder()
			.delete()
			.where('accountId IN (:...accountIds)', {accountIds: [owner.id, otherOwner.id]})
			.execute();
	}

	beforeAll(async () => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		const accountService = app.get(AccountService);
		owner = (await accountService.findByEmail(VERIFIED_ACCOUNT_EMAIL))!;
		otherOwner = (await accountService.findByEmail(SESSION_TEST_ACCOUNT_EMAIL))!;
		ownerAgent = await loginAgent(app.getHttpServer(), VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		otherAgent = await loginAgent(app.getHttpServer(), SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD);

		await removeConnections();
		await accounts.update({id: owner.id}, {baseCurrency: 'EUR'});
		await accounts.update({id: otherOwner.id}, {baseCurrency: null});
		ownerBankAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			syncCoveredFrom: '2026-07-01',
			transactionsFetchedThrough: '2027-03-01',
		});
		const ownerGbpAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			currency: 'GBP',
		});
		otherBankAccount = await fixtures.createBankAccount(await fixtures.createConnection(otherOwner), {
			syncCoveredFrom: '2026-09-01',
			transactionsFetchedThrough: '2026-10-18',
		});
		const exchange = {
			category: null,
			categoryStatus: 'NOT_APPLICABLE',
			...CURRENCY_EXCHANGE_EVENT,
		};

		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-07-05', '-20.00', {category: 'GROCERIES'}),
			bookedRow('2026-07-10', '1000.00', {category: 'INCOME'}),
			bookedRow('2026-07-20', '-100.00', {category: 'GROCERIES'}),
			bookedRow('2026-08-18', '-30.00', {category: 'GROCERIES'}),
			bookedRow('2026-08-31', '-300.00'),
			bookedRow('2026-09-01', '-60.00', {category: 'TRANSFER_OUT'}),
			bookedRow('2026-09-30', '-15.00', {category: 'GROCERIES'}),
			bookedRow('2026-10-01', '-12.30', {category: 'GROCERIES', description: 'Example filter match'}),
			bookedRow('2026-10-03', '-7.70', {category: 'GROCERIES'}),
			bookedRow('2026-10-05', '-50.00', {category: 'TRANSFER_OUT'}),
			bookedRow('2026-10-06', '5.00', {category: 'REFUND'}),
			bookedRow('2026-10-07', '-3.00', {category: null}),
			bookedRow('2026-10-08', '2000.00', {category: 'INCOME'}),
			bookedRow('2026-10-09', '-100.00', {category: null, ownTransferEvidence: 'IBAN'}),
			bookedRow('2026-10-09', '100.00', {category: null, ownTransferEvidence: 'IBAN'}),
			bookedRow('2026-10-10', '-40.00', exchange),
			bookedRow('2026-10-12', '-9.99', {amountInBaseCurrency: null}),
			bookedRow('2026-10-19', '-1000.00', {category: 'GROCERIES'}),
			bookedRow(null, '-20.00', {transactionStatus: 'PDNG'}),
		]);
		const ownerHiddenAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			isHidden: true,
		});
		await fixtures.createTransactions(ownerHiddenAccount, [
			bookedRow('2026-10-03', '-500.00', {category: 'GROCERIES'}),
			bookedRow('2026-10-08', '700.00', {category: 'INCOME'}),
			bookedRow('2026-10-09', '-300.00', {category: null, ownTransferEvidence: 'IBAN'}),
		]);
		await fixtures.createTransactions(ownerGbpAccount, [
			bookedRow('2026-10-02', '-10.00', {
				currency: 'GBP',
				amountInBaseCurrency: '-11.60',
				category: 'GROCERIES',
			}),
		]);
		await fixtures.createTransactions(otherBankAccount, [
			bookedRow('2026-09-10', '-40.00', {category: 'GROCERIES'}),
			bookedRow('2026-09-12', '25.00', {category: null}),
			bookedRow('2026-10-02', '-999.00', {category: 'GROCERIES'}),
		]);
	});

	afterAll(async () => {
		await removeConnections();
	});

	it('summarizes spending, income and pace for a month against the complete months before it, leaving out hidden accounts and internal movements', async () => {
		const response = await ownerAgent.get(SUMMARY).query(OCTOBER).expect(200);
		const body = response.body;

		expect(body).toMatchObject({
			month: '2026-10',
			through: '2026-10-18',
			daysInMonth: 31,
			baseCurrency: 'EUR',
			totals: {spending: '79.60', income: '2000.00', net: '1920.40', ownTransfers: '100.00'},
			excluded: {missingBaseAmount: 1},
		});
		expect(body.daily).toHaveLength(18);
		expect(body.daily.slice(0, 7)).toEqual([
			{day: 1, spending: '12.30', cumulative: '12.30'},
			{day: 2, spending: '11.60', cumulative: '23.90'},
			{day: 3, spending: '7.70', cumulative: '31.60'},
			{day: 4, spending: '0.00', cumulative: '31.60'},
			{day: 5, spending: '50.00', cumulative: '81.60'},
			{day: 6, spending: '-5.00', cumulative: '76.60'},
			{day: 7, spending: '3.00', cumulative: '79.60'},
		]);
		expect(body.daily[17]).toEqual({day: 18, spending: '0.00', cumulative: '79.60'});

		expect(body.baseline).toMatchObject({
			months: ['2026-07', '2026-08', '2026-09'],
			spendingByThrough: '36.67',
			spendingRangeByThrough: {low: '20.00', high: '60.00'},
			incomeByThrough: '333.33',
		});
		expect(body.baseline.daily).toHaveLength(31);
		expect(body.baseline.daily[17]).toEqual({day: 18, average: '36.67', low: '20.00', high: '60.00'});
		expect(body.baseline.daily[30]).toEqual({day: 31, average: '175.00', low: '75.00', high: '330.00'});

		expect(body.categories).toEqual([
			{category: 'TRANSFER_OUT', spending: '50.00', count: 1, baselineAverage: '20.00'},
			{category: 'GROCERIES', spending: '31.60', count: 3, baselineAverage: '16.67'},
			{category: 'UNCATEGORIZED', spending: '3.00', count: 1, baselineAverage: null},
			{category: 'REFUND', spending: '-5.00', count: 1, baselineAverage: null},
		]);
	});

	async function listed(
		cashFlow: 'SPENDING' | 'INCOME',
		from: string,
		to: string,
		filter: Record<string, string> = {},
	) {
		const {body} = await ownerAgent
			.get('/bank-transactions')
			.query({
				'filter[cashFlows][]': cashFlow,
				'filter[baseAmount]': 'PRESENT',
				'filter[date][from]': from,
				'filter[date][to]': to,
				'pagination[pageSize]': '100',
				...filter,
			})
			.expect(200);
		const cents = body.transactions.reduce(
			(total: bigint, {amountInBaseCurrency}: {amountInBaseCurrency: string}) =>
				total + parseCents(amountInBaseCurrency),
			0n,
		);
		return {amount: formatCents(cashFlow === 'SPENDING' ? -cents : cents), count: body.total};
	}

	async function expectCategoriesReconcile(
		summary: {through: string; categories: Array<Record<string, unknown>>},
		from: string,
	) {
		for (const {category, spending, count} of summary.categories) {
			expect(await listed('SPENDING', from, summary.through, {'filter[categories][]': String(category)})).toEqual(
				{
					amount: spending,
					count,
				},
			);
		}
	}

	it('reconciles totals and categories with the filtered transaction list, counting none of its hidden accounts’ rows', async () => {
		for (const filter of [
			{},
			{'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-18'},
			{'filter[search]': 'eXample filter'},
			{
				'filter[search]': 'Example filter',
				'filter[date][from]': '2026-10-01',
				'filter[categories][]': 'GROCERIES',
			},
			{'filter[categorySources][]': 'AI'},
			{'filter[financialEventTypes][]': 'CURRENCY_EXCHANGE'},
			{'filter[categoryStatuses][]': 'FAILED'},
			{'filter[categories][]': 'GROCERIES'},
			{'filter[bankAccountIds][]': otherBankAccount.id},
			{'filter[cashFlows][]': 'INTERNAL'},
			{'filter[baseAmount]': 'MISSING'},
			{'filter[uncategorized]': 'true'},
		]) {
			const {body: totals} = await ownerAgent.get('/bank-transactions/totals').query(filter).expect(200);
			const rows: Array<{
				amountInBaseCurrency: string | null;
				bankAccountHidden: boolean;
				cashFlowTreatment: string;
				creditDebitIndicator: string | null;
				category: string | null;
			}> = [];
			let total = 0;
			for (let pageIndex = 0; ; pageIndex++) {
				const {body: page} = await ownerAgent
					.get('/bank-transactions')
					.query({...filter, 'pagination[pageSize]': 5, 'pagination[pageIndex]': pageIndex})
					.expect(200);
				rows.push(...page.transactions);
				total = page.total;
				if (rows.length >= total) break;
			}
			const counted = rows.filter((row) => row.cashFlowTreatment !== 'INTERNAL' && !row.bankAccountHidden);
			const sum = (flow: string) =>
				counted
					.filter((row) =>
						flow === 'SPENDING'
							? row.creditDebitIndicator === 'DBIT' ||
								(row.creditDebitIndicator === 'CRDT' && row.category === 'REFUND')
							: row.creditDebitIndicator === 'CRDT' && row.category !== 'REFUND',
					)
					.reduce(
						(sum, row) =>
							sum + (row.amountInBaseCurrency === null ? 0n : parseCents(row.amountInBaseCurrency)),
						0n,
					);
			expect(totals.excluded).toEqual({
				missingBaseAmount: counted.filter((row) => row.amountInBaseCurrency === null).length,
			});
			const spending = -sum('SPENDING');
			const income = sum('INCOME');
			expect(totals).toMatchObject({
				baseCurrency: 'EUR',
				count: total,
				spending: formatCents(spending),
				income: formatCents(income),
				net: formatCents(income - spending),
			});
		}
		const ignoredPage = await ownerAgent
			.get('/bank-transactions/totals')
			.query({'pagination[pageSize]': 5, 'sort[by]': 'amount'})
			.expect(200);
		const all = await ownerAgent.get('/bank-transactions/totals').expect(200);
		expect(ignoredPage.body).toEqual(all.body);
		await ownerAgent.get('/bank-transactions/totals').query({'filter[date][from]': '2026-02-30'}).expect(400);
		const {body: totals} = await ownerAgent
			.get('/bank-transactions/totals')
			.query({'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-18'})
			.expect(200);
		expect(totals).toMatchObject({
			spending: '79.60',
			income: '2000.00',
			net: '1920.40',
			excluded: {missingBaseAmount: 1},
		});
		const {body: summary} = await ownerAgent.get(SUMMARY).query(OCTOBER).expect(200);
		const from = '2026-10-01';

		expect((await listed('SPENDING', from, summary.through)).amount).toBe(summary.totals.spending);
		expect((await listed('INCOME', from, summary.through)).amount).toBe(summary.totals.income);
		await expectCategoriesReconcile(summary, from);
	});

	it('totals each day with filtered rows, newest first, adding up to the filter’s totals', async () => {
		const october = {'filter[date][from]': '2026-10-01', 'filter[date][to]': '2026-10-09'};
		const {body} = await ownerAgent.get('/bank-transactions/day-totals').query(october).expect(200);

		expect(body).toEqual({
			baseCurrency: 'EUR',
			days: [
				{date: '2026-10-09', spending: '0.00', income: '0.00', net: '0.00'},
				{date: '2026-10-08', spending: '0.00', income: '2000.00', net: '2000.00'},
				{date: '2026-10-07', spending: '3.00', income: '0.00', net: '-3.00'},
				{date: '2026-10-06', spending: '-5.00', income: '0.00', net: '5.00'},
				{date: '2026-10-05', spending: '50.00', income: '0.00', net: '-50.00'},
				{date: '2026-10-03', spending: '7.70', income: '0.00', net: '-7.70'},
				{date: '2026-10-02', spending: '11.60', income: '0.00', net: '-11.60'},
				{date: '2026-10-01', spending: '12.30', income: '0.00', net: '-12.30'},
			],
		});

		for (const filter of [{'filter[categories][]': 'GROCERIES'}, {'filter[search]': 'Example filter'}, {}]) {
			const query = {...filter, 'filter[date][from]': '2026-07-01', 'filter[date][to]': '2026-10-31'};
			const [{body: days}, {body: totals}] = await Promise.all([
				ownerAgent.get('/bank-transactions/day-totals').query(query).expect(200),
				ownerAgent.get('/bank-transactions/totals').query(query).expect(200),
			]);
			const sum = (field: 'spending' | 'income') =>
				formatCents(
					(days.days as Array<Record<typeof field, string>>).reduce(
						(total, day) => total + parseCents(day[field]),
						0n,
					),
				);
			expect({spending: sum('spending'), income: sum('income')}).toEqual({
				spending: totals.spending,
				income: totals.income,
			});
		}

		const {body: other} = await otherAgent.get('/bank-transactions/day-totals').query(october).expect(200);
		expect(other).toEqual({
			baseCurrency: null,
			days: [{date: '2026-10-02', spending: '999.00', income: '0.00', net: '-999.00'}],
		});
		await ownerAgent.get('/bank-transactions/day-totals').query({'filter[date][from]': '2026-02-30'}).expect(400);
	});

	it('keys rows the AI could not place, refund debits and canonical indicators like the list on the first of a month', async () => {
		const extra = await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-11-01', '-4.00', {category: 'NEEDS_REVIEW'}),
			bookedRow('2026-11-01', '-2.00', {category: 'REFUND'}),
			bookedRow('2026-11-01', '-1.50', {creditDebitIndicator: 'DBIT'}),
			bookedRow('2026-11-01', '10.00', {creditDebitIndicator: 'CRDT', category: 'INCOME'}),
			bookedRow('2026-11-02', '-99.00'),
		]);

		try {
			const {body: summary} = await ownerAgent
				.get(SUMMARY)
				.query({month: '2026-11', asOf: '2026-11-01'})
				.expect(200);

			expect(summary).toMatchObject({
				through: '2026-11-01',
				totals: {spending: '7.50', income: '10.00', net: '2.50'},
				baseline: {months: ['2026-07', '2026-08', '2026-09', '2026-10']},
			});
			expect(summary.daily).toEqual([{day: 1, spending: '7.50', cumulative: '7.50'}]);
			expect(summary.categories).toEqual([
				{category: 'UNCATEGORIZED', spending: '4.00', count: 1, baselineAverage: null},
				{category: 'SHOPPING', spending: '1.50', count: 1, baselineAverage: '0.00'},
				{category: 'REFUND', spending: '2.00', count: 1, baselineAverage: null},
			]);
			expect((await listed('INCOME', '2026-11-01', summary.through)).amount).toBe('10.00');
			await expectCategoriesReconcile(summary, '2026-11-01');
		} finally {
			await fixtures.transactions.delete(extra.map(({id}) => id));
		}
	});

	it('compares with nothing under two complete months, and leaves out another owner’s rows', async () => {
		const {body} = await otherAgent.get(SUMMARY).query(OCTOBER).expect(200);

		expect(body.totals.spending).toBe('999.00');
		expect(body.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(body.categories).toEqual([{category: 'GROCERIES', spending: '999.00', count: 1, baselineAverage: null}]);
	});

	it('compares with the newest six complete months, by the last covered day of a month whose data stops inside it', async () => {
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: '2026-10-18'});
		const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
		await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-02-20', '-5.00', {category: 'GROCERIES'}),
			bookedRow('2026-03-01', '-900.00', {category: 'GROCERIES'}),
			...months.flatMap((month) => [
				bookedRow(`${month}-18`, '-20.00', {category: 'GROCERIES'}),
				bookedRow(`${month}-19`, '-30.00', {category: 'GROCERIES'}),
			]),
			bookedRow('2026-04-02', '-60.00', {category: 'GROCERIES'}),
			bookedRow('2026-10-02', '-10.00', {category: 'GROCERIES'}),
		]);

		for (const asOf of ['2026-10-18', '2026-10-25', '2026-11-03']) {
			const {body} = await agent.get(SUMMARY).query({month: '2026-10', asOf}).expect(200);

			expect(body).toMatchObject({through: '2026-10-18', totals: {spending: '10.00'}});
			expect(body.daily).toHaveLength(18);
			expect(body.baseline).toMatchObject({months, spendingByThrough: '30.00'});
			expect(body.categories).toEqual([
				{category: 'GROCERIES', spending: '10.00', count: 1, baselineAverage: '30.00'},
			]);
		}
	});

	it('compares an ended month with days missing inside it with nothing', async () => {
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.createTransactions(
			bankAccount,
			['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].map((month) =>
				bookedRow(`${month}-05`, '-20.00', {category: 'GROCERIES'}),
			),
		);
		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredFrom: '2026-08-10', syncCoveredThrough: '2026-10-18', transactionsFetchedThrough: '2026-10-18'},
		);
		const read = async (month: string) =>
			(await agent.get(SUMMARY).query({month, asOf: '2026-10-18'}).expect(200)).body;

		expect(await read('2026-08')).toMatchObject({
			through: '2026-08-31',
			totals: {spending: '20.00'},
			baseline: {months: [], spendingByThrough: null},
			categories: [{category: 'GROCERIES', baselineAverage: null}],
		});
		expect((await read('2026-09')).baseline.months).toEqual(['2026-05', '2026-06', '2026-07']);

		await fixtures.bankAccounts.update(
			{id: bankAccount.id},
			{syncCoveredThrough: '2026-08-20', transactionsFetchedThrough: '2026-08-20'},
		);
		expect(await read('2026-08')).toMatchObject({through: '2026-08-20', baseline: {months: []}});
	});

	it('counts and compares nothing in a month no data has come in for', async () => {
		const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await fixtures.bankAccounts.update({id: bankAccount.id}, {transactionsFetchedThrough: '2026-09-30'});
		await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-07-01', '-20.00', {category: 'GROCERIES'}),
			bookedRow('2026-09-10', '-30.00', {category: 'GROCERIES'}),
		]);

		const {body} = await agent.get(SUMMARY).query(OCTOBER).expect(200);

		expect(body).toEqual({
			month: '2026-10',
			interval: 'month',
			start: '2026-10-01',
			end: '2026-10-31',
			through: null,
			daysInMonth: 31,
			baseCurrency: 'EUR',
			totals: {spending: null, income: null, net: null, ownTransfers: null},
			excluded: {missingBaseAmount: 0},
			daily: [],
			baseline: {
				months: [],
				periods: [],
				daily: [],
				spendingByThrough: null,
				spendingRangeByThrough: null,
				incomeByThrough: null,
			},
			categories: [],
			comparisons: {previous: null, lastYear: null},
			scope: {
				bankAccountIds: [bankAccount.id],
				from: '2026-10-01',
				through: null,
				heldBackBy: [{bankAccountId: bankAccount.id, coveredThrough: '2026-09-30'}],
				outOfDate: [],
				newAccounts: [],
				missingDays: [],
			},
		});
	});

	it('compares a past month with whole earlier months, including their 31st', async () => {
		const {body} = await ownerAgent.get(SUMMARY).query({month: '2026-09', asOf: '2026-10-18'}).expect(200);

		expect(body).toMatchObject({through: '2026-09-30', daysInMonth: 30, totals: {spending: '75.00'}});
		expect(body.daily).toHaveLength(30);
		expect(body.baseline).toMatchObject({
			months: ['2026-07', '2026-08'],
			spendingByThrough: '225.00',
			spendingRangeByThrough: {low: '120.00', high: '330.00'},
			incomeByThrough: '500.00',
		});
		expect(body.baseline.daily[29]).toEqual({day: 30, average: '75.00', low: '30.00', high: '120.00'});
		expect(body.categories).toEqual([
			{category: 'TRANSFER_OUT', spending: '60.00', count: 1, baselineAverage: '0.00'},
			{category: 'GROCERIES', spending: '15.00', count: 1, baselineAverage: '75.00'},
		]);
	});

	it('keeps same-day comparisons on the last day of the current month', async () => {
		const {body} = await ownerAgent.get(SUMMARY).query({month: '2026-09', asOf: '2026-09-30'}).expect(200);
		expect(body.baseline).toMatchObject({
			spendingByThrough: '75.00',
			spendingRangeByThrough: {low: '30.00', high: '120.00'},
		});
	});

	it('includes every day of longer baseline months when viewing completed February', async () => {
		const extra = await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2027-01-28', '-10.00', {category: 'GROCERIES'}),
			bookedRow('2027-01-31', '-90.00', {category: 'GROCERIES'}),
			bookedRow('2027-01-31', '300.00', {category: 'INCOME'}),
			bookedRow('2027-02-01', '-15.00', {category: 'GROCERIES'}),
		]);
		try {
			const {body} = await ownerAgent.get(SUMMARY).query({month: '2027-02', asOf: '2027-03-01'}).expect(200);
			expect(body.baseline).toMatchObject({
				months: ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'],
				spendingByThrough: '264.10',
				spendingRangeByThrough: {low: '0.00', high: '1079.60'},
				incomeByThrough: '383.33',
			});
			expect(body.baseline.daily[27]).toEqual({day: 28, average: '196.60', low: '0.00', high: '1079.60'});
			expect(body.categories).toEqual([
				{category: 'GROCERIES', spending: '15.00', count: 1, baselineAverage: '196.10'},
			]);
		} finally {
			await fixtures.transactions.delete(extra.map(({id}) => id));
		}
	});

	it('compares with nothing before the first booked transaction', async () => {
		const {body} = await ownerAgent.get(SUMMARY).query({month: '2026-07', asOf: '2026-10-18'}).expect(200);

		expect(body.baseline).toEqual({
			months: [],
			periods: [],
			daily: [],
			spendingByThrough: null,
			spendingRangeByThrough: null,
			incomeByThrough: null,
		});
		expect(body.categories).toEqual([{category: 'GROCERIES', spending: '120.00', count: 2, baselineAverage: null}]);
	});

	it.each([
		['a missing month', {asOf: '2026-10-18'}],
		['a month out of range', {month: '2026-13', asOf: '2026-10-18'}],
		['a malformed month', {month: '2026-1', asOf: '2026-10-18'}],
		['a two-digit year', {month: '0050-04', asOf: '2026-10-18'}],
		['a missing day', {month: '2026-10'}],
		['an impossible day', {month: '2026-10', asOf: '2026-02-30'}],
		['a month after the given day', {month: '2026-11', asOf: '2026-10-18'}],
	])('rejects %s', async (_case, query) => {
		await ownerAgent.get(SUMMARY).query(query).expect(400);
	});

	it('explains why a month after the given day is rejected', async () => {
		const {body} = await ownerAgent.get(SUMMARY).query({month: '2026-11', asOf: '2026-10-31'}).expect(400);
		expect(body).toMatchObject({
			code: 'invalid_request',
			fields: [{field: 'month', rule: "The summary month can't start after the given date."}],
		});
	});

	it('counts uncategorized transactions across all months, each count opening a list of that many rows', async () => {
		const extra = await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-07-15', '-5.00', {category: 'NEEDS_REVIEW'}),
			bookedRow(null, '-6.00', {category: null, categoryStatus: 'FAILED', amountInBaseCurrency: null}),
			bookedRow('2026-08-03', '-7.00', {category: null, categoryStatus: 'PROCESSING'}),
		]);
		const otherExtra = await fixtures.createTransaction(
			otherBankAccount,
			bookedRow('2026-08-03', '-8.00', {category: 'NEEDS_REVIEW'}),
		);

		try {
			const {body} = await ownerAgent.get('/bank-transactions/review-counts').expect(200);
			expect(body).toEqual({
				needsReview: 1,
				categorizationFailed: 1,
				categorizing: 1,
				missingBaseAmount: 2,
				uncategorized: 2,
				waiting: 0,
				waitingUntil: null,
				waitingLast: null,
			});

			const {waitingUntil, waitingLast, ...listedCounts} = body as BankTransactionReviewCounts;
			const listTotal = async (filter: Record<string, string | string[]>, agent = ownerAgent) =>
				(await agent.get('/bank-transactions').query(filter).expect(200)).body.total;
			expect({
				uncategorized: await listTotal({'filter[uncategorized]': 'true'}),
				waiting: await listTotal({'filter[waiting]': 'true'}),
				needsReview: await listTotal({'filter[categories][]': 'NEEDS_REVIEW'}),
				categorizationFailed: await listTotal({'filter[categoryStatuses][]': 'FAILED'}),
				categorizing: await listTotal({'filter[categoryStatuses][]': 'CATEGORIZING'}),
				missingBaseAmount: await listTotal({
					'filter[baseAmount]': 'MISSING',
					'filter[cashFlows][]': ['SPENDING', 'INCOME'],
				}),
			} satisfies Omit<BankTransactionReviewCounts, 'waitingUntil' | 'waitingLast'>).toEqual(listedCounts);
			const {body: totals} = await ownerAgent
				.get('/bank-transactions/totals')
				.query({'filter[uncategorized]': 'true'})
				.expect(200);
			expect(totals.count).toBe(body.uncategorized);
			expect(await listTotal({'filter[needsAttention]': 'true'})).toBe(2);
			const {body: otherCounts} = await otherAgent.get('/bank-transactions/review-counts').expect(200);
			expect(otherCounts.uncategorized).toBe(1);
			expect(await listTotal({'filter[uncategorized]': 'true'}, otherAgent)).toBe(1);
			await ownerAgent.get('/bank-transactions').query({'filter[uncategorized]': 'false'}).expect(400);
		} finally {
			await fixtures.transactions.delete([...extra.map(({id}) => id), otherExtra.id]);
		}
	});

	describe('cash flow', () => {
		const period = (
			start: string,
			end: string,
			complete: boolean,
			spending: string,
			income: string,
			covered: PeriodCoverage = complete ? 'whole' : 'part',
			missingBaseAmount = 0,
		) => ({
			start,
			end,
			complete,
			covered,
			spending,
			income,
			net: formatCents(parseCents(income) - parseCents(spending)),
			excluded: {missingBaseAmount},
		});
		const unknown = (start: string, end: string) => ({
			start,
			end,
			complete: false,
			covered: 'none',
			spending: null,
			income: null,
			net: null,
			excluded: {missingBaseAmount: 0},
		});

		it('totals every month asked for, unknown before the data starts, cutting the running month at the given day', async () => {
			const {body} = await ownerAgent
				.get(CASH_FLOW)
				.query({interval: 'month', from: '2026-05-20', to: '2026-10-18', asOf: '2026-10-18'})
				.expect(200);

			expect(body).toMatchObject({
				baseCurrency: 'EUR',
				interval: 'month',
				periods: [
					unknown('2026-05-01', '2026-05-31'),
					unknown('2026-06-01', '2026-06-30'),
					period('2026-07-01', '2026-07-31', true, '120.00', '1000.00', 'whole'),
					period('2026-08-01', '2026-08-31', true, '330.00', '0.00'),
					period('2026-09-01', '2026-09-30', true, '75.00', '0.00'),
					period('2026-10-01', '2026-10-18', false, '79.60', '2000.00', 'part', 1),
				],
				scope: {from: '2026-05-01', through: '2026-10-18'},
			});
		});

		it('says which months the owner’s data covers whole, in part or not at all', async () => {
			const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(bankAccount.id, {
				syncCoveredFrom: '2026-06-10',
				transactionsFetchedThrough: '2026-08-20',
			});
			await fixtures.createTransactions(bankAccount, [bookedRow('2026-06-10', '-40.00')]);

			const {body} = await agent
				.get(CASH_FLOW)
				.query({interval: 'month', from: '2026-01-01', to: '2026-10-18', asOf: '2026-10-18'})
				.expect(200);
			expect(body.periods).toEqual([
				unknown('2026-01-01', '2026-01-31'),
				unknown('2026-02-01', '2026-02-28'),
				unknown('2026-03-01', '2026-03-31'),
				unknown('2026-04-01', '2026-04-30'),
				unknown('2026-05-01', '2026-05-31'),
				period('2026-06-01', '2026-06-30', false, '40.00', '0.00', 'part'),
				period('2026-07-01', '2026-07-31', true, '0.00', '0.00', 'whole'),
				period('2026-08-01', '2026-08-20', false, '0.00', '0.00', 'part'),
				unknown('2026-09-01', '2026-09-30'),
				unknown('2026-10-01', '2026-10-18'),
			]);
		});

		it('counts each payment in the month it was made, as the list filtered to that month shows it', async () => {
			const {agent, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await fixtures.bankAccounts.update(bankAccount.id, {
				syncCoveredFrom: '2026-08-01',
				transactionsFetchedThrough: '2026-09-30',
			});
			const [paidInAugust] = await fixtures.createTransactions(bankAccount, [
				bookedRow('2026-09-02', '-40.00', {transactionDate: '2026-08-31'}),
				bookedRow('2026-09-05', '-10.00'),
				bookedRow(null, '-5.00', {transactionDate: '2026-09-06', transactionStatus: 'PDNG'}),
			]);

			const {body} = await agent
				.get(CASH_FLOW)
				.query({interval: 'month', from: '2026-08-01', to: '2026-09-30', asOf: '2026-09-30'})
				.expect(200);
			expect(body.periods).toEqual([
				period('2026-08-01', '2026-08-31', true, '40.00', '0.00'),
				period('2026-09-01', '2026-09-30', false, '15.00', '0.00', 'whole'),
			]);

			const august = await agent
				.get('/bank-transactions')
				.query({'filter[date][from]': '2026-08-01', 'filter[date][to]': '2026-08-31'})
				.expect(200);
			expect(august.body.transactions.map(({id}: {id: string}) => id)).toEqual([paidInAugust.id]);
		});

		it('matches the monthly summary totals for every month', async () => {
			const {body} = await ownerAgent
				.get(CASH_FLOW)
				.query({interval: 'month', from: '2026-07-01', to: '2026-10-18', asOf: '2026-10-18'})
				.expect(200);
			for (const row of body.periods) {
				const {body: summary} = await ownerAgent
					.get(SUMMARY)
					.query({month: row.start.slice(0, 7), asOf: '2026-10-18'})
					.expect(200);
				expect([row.spending, row.income, row.net]).toEqual([
					summary.totals.spending,
					summary.totals.income,
					summary.totals.net,
				]);
			}
		});

		it('groups weeks from Monday and reconciles each with the filtered list', async () => {
			const {body} = await ownerAgent
				.get(CASH_FLOW)
				.query({interval: 'week', from: '2026-09-30', to: '2026-10-18', asOf: '2026-10-18'})
				.expect(200);

			expect(body.periods).toEqual([
				period('2026-09-28', '2026-10-04', true, '46.60', '0.00'),
				period('2026-10-05', '2026-10-11', true, '48.00', '2000.00'),
				period('2026-10-12', '2026-10-18', false, '0.00', '0.00', 'whole', 1),
			]);
			for (const row of body.periods) {
				expect((await listed('SPENDING', row.start, row.end)).amount).toBe(row.spending);
				expect((await listed('INCOME', row.start, row.end)).amount).toBe(row.income);
			}
		});

		it('totals whole years and leaves out another owner’s rows', async () => {
			const {body} = await otherAgent
				.get(CASH_FLOW)
				.query({interval: 'year', from: '2024-03-01', to: '2026-12-02', asOf: '2026-12-02'})
				.expect(200);

			expect(body).toMatchObject({
				baseCurrency: null,
				interval: 'year',
				periods: [
					unknown('2024-01-01', '2024-12-31'),
					unknown('2025-01-01', '2025-12-31'),
					period('2026-01-01', '2026-10-18', false, '1039.00', '25.00'),
				],
			});
		});

		it('counts an uncategorized credit as income, as the monthly summary does', async () => {
			const [{body: flow}, {body: summary}] = await Promise.all([
				otherAgent
					.get(CASH_FLOW)
					.query({interval: 'month', from: '2026-09-01', to: '2026-09-30', asOf: '2026-10-18'})
					.expect(200),
				otherAgent.get(SUMMARY).query({month: '2026-09', asOf: '2026-10-18'}).expect(200),
			]);

			expect(flow.periods).toEqual([period('2026-09-01', '2026-09-30', true, '40.00', '25.00')]);
			expect([flow.periods[0].spending, flow.periods[0].income]).toEqual([
				summary.totals.spending,
				summary.totals.income,
			]);
		});

		it('marks a first week that starts before the history as partial', async () => {
			const {body} = await ownerAgent
				.get(CASH_FLOW)
				.query({interval: 'week', from: '2026-07-01', to: '2026-07-12', asOf: '2026-10-18'})
				.expect(200);

			expect(body.periods).toEqual([
				period('2026-06-29', '2026-07-05', false, '20.00', '0.00'),
				period('2026-07-06', '2026-07-12', true, '0.00', '1000.00'),
			]);
		});

		it.each([
			['104 weeks', {interval: 'week', from: '2024-10-21', to: '2026-10-18', asOf: '2026-10-18'}],
			['240 months', {interval: 'month', from: '2006-11-01', to: '2026-10-18', asOf: '2026-10-18'}],
			['20 years', {interval: 'year', from: '2007-01-01', to: '2026-10-18', asOf: '2026-10-18'}],
		])('accepts exactly %s', async (_case, query) => {
			await ownerAgent.get(CASH_FLOW).query(query).expect(200);
		});

		it.each([
			[
				'a range that runs backwards',
				{interval: 'month', from: '2026-10-02', to: '2026-10-01', asOf: '2026-10-01'},
				'to',
				"The end date can't be before the start date.",
			],
			[
				'more than 104 weeks',
				{interval: 'week', from: '2024-10-01', to: '2026-10-18', asOf: '2026-10-18'},
				'from',
				'A report by week can cover at most 104 weeks, counting partial ones.',
			],
			[
				'more than 240 months',
				{interval: 'month', from: '2006-10-01', to: '2026-10-18', asOf: '2026-10-18'},
				'from',
				'A report by month can cover at most 240 months, counting partial ones.',
			],
			[
				'more than 20 years',
				{interval: 'year', from: '2006-12-31', to: '2026-10-18', asOf: '2026-10-18'},
				'from',
				'A report by year can cover at most 20 years, counting partial ones.',
			],
			[
				'an end after the given date',
				{interval: 'month', from: '2026-10-01', to: '2026-10-19', asOf: '2026-10-18'},
				'to',
				"The end date can't be after the given date.",
			],
		])('explains why it rejects %s', async (_case, query, field, rule) => {
			const {body} = await ownerAgent.get(CASH_FLOW).query(query).expect(400);
			expect(body).toMatchObject({
				code: 'invalid_request',
				fields: [{field, rule}],
			});
		});

		it.each([
			['an unknown interval', {interval: 'day', from: '2026-10-01', to: '2026-10-18', asOf: '2026-10-18'}],
			['a month where a day belongs', {interval: 'month', from: '2026-01', to: '2026-10-18', asOf: '2026-10-18'}],
			['a missing end', {interval: 'month', from: '2026-01-01'}],
			['a missing date', {interval: 'month', from: '2026-01-01', to: '2026-10-18'}],
			['an impossible day', {interval: 'month', from: '2026-01-01', to: '2026-02-30', asOf: '2026-02-30'}],
		])('rejects %s', async (_case, query) => {
			await ownerAgent.get(CASH_FLOW).query(query).expect(400);
		});
	});
	describe('balance trend', () => {
		const TREND = '/bank-transactions/balance-trend';
		let euroAccount: BankAccount;
		let kronaAccount: BankAccount;

		beforeAll(async () => {
			const connection = await fixtures.createConnection(owner);
			[euroAccount, kronaAccount] = await fixtures.createBankAccounts(connection, [
				{currency: 'EUR', currentBalanceAmount: '1000.00', transactionsFetchedThrough: '2019-03-31'},
				{currency: 'SEK', currentBalanceAmount: '10000.00'},
			]);
			const inactive = await fixtures.createBankAccount(connection, {
				isActive: false,
				currentBalanceAmount: '5.00',
			});
			const cancelled = await fixtures.createBankAccount(
				await fixtures.createConnection(owner, {status: 'CANCELLED'}),
				{currentBalanceAmount: '7.00'},
			);
			await fixtures.createTransactions(euroAccount, [
				bookedRow('2019-01-10', '500.00'),
				bookedRow('2019-02-05', '-200.00'),
				bookedRow('2019-03-20', '300.00'),
				bookedRow(null, '-50.00', {transactionStatus: 'PDNG'}),
			]);
			await fixtures.createTransactions(kronaAccount, [bookedRow('2019-02-15', '1000.00', {currency: 'SEK'})]);
			await fixtures.createTransactions(inactive, [bookedRow('2018-06-01', '5.00')]);
			await fixtures.createTransactions(cancelled, [bookedRow('2018-06-01', '7.00')]);
			await app.get(DataSource).query(
				`INSERT INTO "bank_transaction_fx_rates" ("currency", "rateDate", "rateToEur", "provider")
				VALUES ('SEK', '2019-02-28', 10, 'ECB'), ('SEK', '2019-03-29', 11, 'ECB')
				ON CONFLICT DO NOTHING`,
			);
		});

		it('rebuilds each month-end balance from today’s balances in each account’s currency, and converts it at that month’s rate', async () => {
			const {body} = await ownerAgent
				.get(TREND)
				.query({interval: 'month', from: '2018-12-01', to: '2019-03-31', asOf: '2026-10-18'})
				.expect(200);
			const balances = (euro: string | null, krona: string | null, ownKrona: string | null) =>
				[
					{id: euroAccount.id, balance: euro, ownBalance: euro},
					{id: kronaAccount.id, balance: krona, ownBalance: ownKrona},
				].sort((a, b) => a.id.localeCompare(b.id));

			expect(body.baseCurrency).toBe('EUR');
			expect(body.interval).toBe('month');
			expect(
				body.periods.map((period: {accounts: {id: string}[]}) => ({
					...period,
					accounts: [...period.accounts].sort((a, b) => a.id.localeCompare(b.id)),
				})),
			).toEqual([
				{
					start: '2019-01-01',
					end: '2019-01-31',
					complete: true,
					total: '900.00',
					unknownBalances: 1,
					accounts: balances('900.00', null, null),
				},
				{
					start: '2019-02-01',
					end: '2019-02-28',
					complete: true,
					total: '1700.00',
					unknownBalances: 0,
					accounts: balances('700.00', '1000.00', '10000.00'),
				},
				{
					start: '2019-03-01',
					end: '2019-03-31',
					complete: true,
					total: '1909.09',
					unknownBalances: 0,
					accounts: balances('1000.00', '909.09', '10000.00'),
				},
			]);
		});

		it('counts the shown accounts that held money before their history starts, until it does', async () => {
			const {agent, connection} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			const [longHeld, fromZero, shortHistory, hidden] = await fixtures.createBankAccounts(connection, [
				{currentBalanceAmount: '1000.00', transactionsFetchedThrough: '2019-03-31'},
				{currentBalanceAmount: '300.00'},
				{currentBalanceAmount: '5000.00'},
				{currentBalanceAmount: '7000.00'},
			]);
			await fixtures.bankAccounts.update(hidden.id, {isHidden: true});
			await fixtures.createTransactions(longHeld, [bookedRow('2019-01-10', '-10.00')]);
			await fixtures.createTransactions(fromZero, [
				bookedRow('2019-02-05', '500.00'),
				bookedRow('2019-03-05', '-200.00'),
			]);
			await fixtures.createTransactions(shortHistory, [bookedRow('2019-03-10', '-20.00')]);
			await fixtures.createTransactions(hidden, [bookedRow('2019-03-10', '-20.00')]);
			const {body} = await agent
				.get(TREND)
				.query({interval: 'month', from: '2018-12-01', to: '2019-03-31', asOf: '2026-10-18'})
				.expect(200);
			expect(
				(body as BankBalanceTrend).periods.map(({end, total, unknownBalances}) => ({
					end,
					total,
					unknownBalances,
				})),
			).toEqual([
				{end: '2019-01-31', total: '1000.00', unknownBalances: 1},
				{end: '2019-02-28', total: '1500.00', unknownBalances: 1},
				{end: '2019-03-31', total: '6300.00', unknownBalances: 0},
			]);
		});

		it('ends a running week at the given day, at the rate published by then', async () => {
			const {body} = await ownerAgent
				.get(TREND)
				.query({interval: 'week', from: '2019-03-18', to: '2019-03-20', asOf: '2019-03-20'})
				.expect(200);
			expect(body.periods).toEqual([
				expect.objectContaining({start: '2019-03-18', end: '2019-03-20', complete: false, total: '2000.00'}),
			]);
		});

		it('rebuilds each day-end balance across a month end the way it rebuilds month ends', async () => {
			const {body} = await ownerAgent
				.get(TREND)
				.query({interval: 'day', from: '2019-01-30', to: '2019-02-06', asOf: '2026-10-18'})
				.expect(200);
			expect(body.interval).toBe('day');
			expect(
				body.periods.map(({start, end, complete, total}: Record<string, unknown>) => ({
					start,
					end,
					complete,
					total,
				})),
			).toEqual([
				...['01-30', '01-31', '02-01', '02-02', '02-03', '02-04'].map((day) => ({
					start: `2019-${day}`,
					end: `2019-${day}`,
					complete: true,
					total: '900.00',
				})),
				{start: '2019-02-05', end: '2019-02-05', complete: true, total: '700.00'},
				{start: '2019-02-06', end: '2019-02-06', complete: true, total: '700.00'},
			]);
		});

		it('rebuilds day ends from the bank-reported balance, counting what it already holds however late it is booked', async () => {
			const connection = await fixtures.createConnection(owner);
			try {
				const account = await fixtures.createBankAccount(connection, {
					currentBalanceAmount: '500.00',
					balanceUpdatedAt: new Date('2020-03-08T18:00:00Z'),
				});
				await fixtures.createTransactions(account, [
					bookedRow('2020-03-02', '-30.00'),
					bookedRow('2020-03-09', '-100.00', {transactionDate: '2020-03-07'}),
					bookedRow('2020-03-07', '-20.00', {transactionDate: '2020-03-09'}),
					bookedRow('2020-03-09', '-40.00', {transactionDate: '2020-03-09'}),
					bookedRow('2020-03-09', '-80.00', {
						transactionDate: '2020-03-07',
						transactionStatus: 'PDNG',
					}),
				]);
				const {body} = await ownerAgent
					.get(TREND)
					.query({interval: 'day', from: '2020-03-06', to: '2020-03-09', asOf: '2026-10-18'})
					.expect(200);
				expect(
					(body as BankBalanceTrend).periods.map(({end, accounts}) => ({
						end,
						balance: accounts.find(({id}) => id === account.id)?.balance,
					})),
				).toEqual([
					{end: '2020-03-06', balance: '620.00'},
					{end: '2020-03-07', balance: '600.00'},
					{end: '2020-03-08', balance: '500.00'},
					{end: '2020-03-09', balance: '500.00'},
				]);
			} finally {
				await fixtures.connections.delete({id: connection.id});
			}
		});

		it('takes the reported and added days in the owner time zone, and an imported balance on its stored day', async () => {
			const {owner: westOwner, agent, connection: bank} = await createBankingOwner(app, {baseCurrency: 'EUR'});
			await accounts.update({id: westOwner.id}, {timeZone: 'America/New_York'});
			const files = await fixtures.createConnection(westOwner, {provider: 'file'});
			const reportedLate = await fixtures.createBankAccount(bank, {
				currentBalanceAmount: '500.00',
				balanceUpdatedAt: new Date('2020-03-02T04:30:00Z'),
				transactionsFetchedThrough: '2020-03-02',
			});
			const addedLate = await fixtures.createBankAccount(bank, {currentBalanceAmount: '100.00'});
			await fixtures.bankAccounts.update(addedLate.id, {createdAt: new Date('2020-02-29T04:30:00Z')});
			const imported = await fixtures.createBankAccount(files, {
				currentBalanceAmount: '300.00',
				balanceUpdatedAt: new Date('2020-03-01T00:00:00.000Z'),
			});
			await fixtures.createTransactions(reportedLate, [
				bookedRow('2020-02-25', '-30.00'),
				bookedRow('2020-03-02', '-40.00', {transactionDate: '2020-03-02'}),
			]);
			await fixtures.createTransactions(imported, [
				bookedRow('2020-02-20', '-10.00'),
				bookedRow('2020-03-01', '-50.00'),
			]);
			const {body} = await agent
				.get(TREND)
				.query({interval: 'day', from: '2020-02-28', to: '2020-03-02', asOf: '2026-10-18'})
				.expect(200);
			const balances = (id: string) =>
				(body as BankBalanceTrend).periods.map(
					({accounts: rows}) => rows.find((row) => row.id === id)?.balance,
				);
			expect(balances(reportedLate.id)).toEqual(['500.00', '500.00', '500.00', '500.00']);
			expect(balances(addedLate.id)).toEqual(['100.00', '100.00', '100.00', '100.00']);
			expect(balances(imported.id)).toEqual(['350.00', '350.00', '300.00', '300.00']);
		});

		it('accepts exactly 92 days', async () => {
			await ownerAgent
				.get(TREND)
				.query({interval: 'day', from: '2019-01-01', to: '2019-04-02', asOf: '2026-10-18'})
				.expect(200);
		});

		it('has no total or converted balance where an account with history has no exchange rate yet, only its own', async () => {
			const {body} = await ownerAgent
				.get(TREND)
				.query({interval: 'week', from: '2019-02-18', to: '2019-02-24', asOf: '2026-10-18'})
				.expect(200);
			expect(body.periods).toEqual([expect.objectContaining({end: '2019-02-24', total: null})]);
			expect((body as BankBalanceTrend).periods[0].accounts).toContainEqual({
				id: kronaAccount.id,
				balance: null,
				ownBalance: '10000.00',
			});
		});

		it('leaves another owner’s accounts out', async () => {
			const {body} = await otherAgent
				.get(TREND)
				.query({interval: 'year', from: '2019-01-01', to: '2019-12-31', asOf: '2026-10-18'})
				.expect(200);
			expect(body).toMatchObject({baseCurrency: null, interval: 'year', periods: []});
		});

		it.each([
			[
				'a backwards range',
				{interval: 'month', from: '2019-03-01', to: '2019-01-31', asOf: '2026-10-18'},
				'to',
				"The end date can't be before the start date.",
			],
			[
				'a range past the given day',
				{interval: 'month', from: '2019-01-01', to: '2019-03-31', asOf: '2019-03-30'},
				'to',
				"The end date can't be after the given date.",
			],
			[
				'more than 20 years',
				{interval: 'year', from: '1999-01-01', to: '2019-12-31', asOf: '2026-10-18'},
				'from',
				'A report by year can cover at most 20 years, counting partial ones.',
			],
			[
				'more than 92 days',
				{interval: 'day', from: '2019-01-01', to: '2019-04-03', asOf: '2026-10-18'},
				'from',
				'A report by day can cover at most 92 days, counting partial ones.',
			],
		])('rejects %s', async (_, query, field, rule) => {
			const response = await ownerAgent.get(TREND).query(query).expect(400);
			expect(response.body).toMatchObject({
				code: 'invalid_request',
				fields: [{field, rule}],
			});
		});
	});
});
