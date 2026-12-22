import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankTransactionRecurring,
	RecurringExpectedPayments,
	ScopedRecurringExpectedPayments,
	ScopedRecurringSeriesLists,
} from '@wisp/contracts';
import {Job} from 'bullmq';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {ArrayContains, DataSource, In, type QueryDeepPartialEntity, Repository, SelectQueryBuilder} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {RECOMPUTE_OWN_TRANSFERS_JOB} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankTransactionAmountConversionProcessor} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.processor';
import {BankTransactionAmountConversionJobData} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.queue.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {RecurringContinuationUnlink} from '@modules/banking/recurring/recurring-continuation-unlink.entity';
import * as detection from '@modules/banking/recurring/recurring-series-detection';
import {seriesKey} from '@modules/banking/recurring/recurring-series-detection';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';
import {
	RECURRING_DETECTION_RULES_VERSION,
	RecurringSeriesService,
} from '@modules/banking/recurring/recurring-series.service';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';
import {parseCents} from '@modules/banking/reports/bank-transaction-summary';
import {ReportScopeService} from '@modules/banking/reports/report-scope.service';

import {
	BankingFixtures,
	CURRENCY_EXCHANGE_EVENT,
	bookedRow as fixtureBookedRow,
} from '../../../scripts/seed-data/banking-fixtures';
import {
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {createBankingOwner} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {refusal} from '../../utils/refusal';

const AS_OF = '2026-10-17';
const MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

const bookedRow: typeof fixtureBookedRow = (date, amount, overrides = {}) =>
	fixtureBookedRow(date, amount, {category: 'SERVICES', ...overrides});

type SeriesBody = {
	key: string;
	name: string;
	cadence: string;
	amountKind: string;
	currency: string;
	typicalAmount: string;
	monthlyEquivalent: string | null;
	transactionCount: number;
	nextExpectedDate: string;
	status: string;
	flags: string[];
	priceChange: {amount: string; since: string} | null;
	priceHistory: {amount: string; from: string; to: string; count: number}[] | null;
	hidden: boolean;
	category: string | null;
	merchantLogoUrl: string | null;
};

function sepaNaming(name: string) {
	return `SEPA Incasso Naam: ${name} IBAN: NL91ABNA0417164300`;
}

function monthly(day: string, amount: string, counterpartyName: string, overrides: Record<string, unknown> = {}) {
	return MONTHS.map((month) =>
		bookedRow(`${month}-${day}`, amount, {counterpartyName, description: counterpartyName, ...overrides}),
	);
}

describe('Recurring amounts and expected payments', () => {
	let app: INestApplication;
	let fixtures: BankingFixtures;
	let owner: Account;
	let otherOwner: Account;
	let ownerAgent: TestAgent;
	let otherAgent: TestAgent;
	let ownerBankAccount: BankAccount;

	type ListBody = {
		series: SeriesBody[];
		monthlyTotal: string;
		unconvertedCount: number;
		thisMonth: {month: string; paid: string; remaining: string};
		nextMonth: {month: string; remaining: string};
		baseCurrency: string | null;
	};
	const lists = async (agent: TestAgent, asOf: string = AS_OF) =>
		(await agent.get('/recurring-series').query({asOf}).expect(200)).body as Omit<
			ScopedRecurringSeriesLists,
			'expenses' | 'income'
		> & {expenses: ListBody; income: ListBody};
	const list = async (agent: TestAgent, direction: 'EXPENSE' | 'INCOME' = 'EXPENSE') => {
		const {expenses, income} = await lists(agent);
		return direction === 'EXPENSE' ? expenses : income;
	};
	const byName = <T extends SeriesBody>(series: T[], name: string) => series.filter((entry) => entry.name === name);
	const hide = (agent: TestAgent, key: string, hidden = true) =>
		agent.patch(`/recurring-series/${key}/hidden`).send({hidden});
	const recurring = async (agent: TestAgent, id: string, asOf: string = AS_OF) =>
		(await agent.get(`/bank-transactions/${id}/recurring`).query({asOf}).expect(200).expect('Content-Type', /json/))
			.body as BankTransactionRecurring | null;
	const payments = async (rows: BankTransaction[]) => {
		const saved = await fixtures.transactions.findBy({id: In(rows.map(({id}) => id))});
		return rows.map((row) => {
			const {id, transactionDate, bookingDate, amount, currency} = saved.find(({id}) => id === row.id)!;
			return {id, transactionDate, bookingDate, amount, currency};
		});
	};

	beforeAll(async () => {
		app = getApp();
		fixtures = new BankingFixtures(app);
		const accounts: Repository<Account> = app.get(getRepositoryToken(Account));
		const accountService = app.get(AccountService);
		owner = (await accountService.findByEmail(VERIFIED_ACCOUNT_EMAIL))!;
		otherOwner = (await accountService.findByEmail(SESSION_TEST_ACCOUNT_EMAIL))!;
		ownerAgent = await loginAgent(app.getHttpServer(), VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		otherAgent = await loginAgent(app.getHttpServer(), SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD);
		await accounts.update({id: owner.id}, {baseCurrency: 'EUR'});

		ownerBankAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner));
		const ownerGbpAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			currency: 'GBP',
		});
		const otherBankAccount = await fixtures.createBankAccount(await fixtures.createConnection(otherOwner));

		await fixtures.createTransactions(ownerBankAccount, [
			...monthly('03', '-29.99', 'Example Gym', {category: 'HEALTH'}),
			...monthly('08', '-10.00', 'Example Streaming').slice(0, 5),
			bookedRow('2026-10-08', '-11.50', {
				counterpartyName: 'Example Streaming',
				description: 'Example Streaming',
			}),
			...monthly('14', '-45.00', 'Example Phone').slice(0, 5),
			...monthly('02', '-15.00', 'Example Magazine').slice(0, 2),
			bookedRow('2026-04-02', '-15.00', {counterpartyName: 'Example Magazine', description: 'Example Magazine'}),
			...['2024-09-12', '2025-09-12', '2026-09-14'].map((date) =>
				bookedRow(date, '-120.00', {
					counterpartyName: 'Example Insurer',
					description: 'Example Insurer',
					category: 'INSURANCE',
				}),
			),
			...['2026-06-02', '2026-06-20', '2026-07-30', '2026-08-04', '2026-09-27', '2026-10-01'].map((date) =>
				bookedRow(date, '-15.00', {counterpartyName: 'Example Shop', description: 'Example Shop'}),
			),
			...monthly('10', '-200.00', 'Example Savings', {ownTransferEvidence: 'IBAN', category: 'TRANSFER_OUT'}),
			...monthly('11', '-50.00', 'Example Exchange', {
				category: null,
				categoryStatus: 'NOT_APPLICABLE',
				...CURRENCY_EXCHANGE_EVENT,
			}),
			...monthly('12', '5.00', 'Example Refunder', {category: 'REFUND'}),
			...monthly('13', '-7.00', 'Example Pending', {transactionStatus: 'PDNG'}),
			...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME', bookingDateFilled: true}),
			...MONTHS.slice(0, 4).map((month, index) =>
				bookedRow(`${month}-27`, '-650.00', {
					transactionStatus: index === 0 ? null : 'COMPLETED',
					counterpartyName: null,
					description: 'Transfer to ALEX-SAM EXAMPLE',
					category: 'HOUSING_AND_UTILITIES',
				}),
			),
			bookedRow('2026-09-27', '-650.00', {
				counterpartyName: 'Alex-Sam Exämple',
				description: 'rent',
				category: 'HOUSING_AND_UTILITIES',
			}),
		]);
		await fixtures.createTransactions(ownerGbpAccount, [
			...monthly('03', '-29.99', 'Example Gym', {currency: 'GBP', amountInBaseCurrency: '-34.50'}),
		]);
		await fixtures.createTransactions(otherBankAccount, monthly('04', '-60.00', 'Example Club'));
	});

	it('shows a varying bill at its usual amount with its range and recent payments, flagging a high latest one', async () => {
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {connection, bankAccount: bank} = fresh;
		try {
			const amounts = ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'];
			const rows = await fixtures.createTransactions(
				bank,
				MONTHS.map((month, index) =>
					bookedRow(`${month}-05`, `-${amounts[index]}`, {
						counterpartyName: 'Example Energy',
						description: 'Example Energy',
						category: 'UTILITIES',
					}),
				),
			);
			const read = async (asOf: string) =>
				(await fresh.agent.get('/recurring-series').query({asOf}).expect(200)).body.expenses;

			const paid = await read(AS_OF);
			expect(paid.series).toEqual([
				expect.objectContaining({
					name: 'Example Energy',
					amountKind: 'VARIABLE',
					typicalAmount: '78.50',
					latestAmount: '160.00',
					amountRange: {low: '48.00', high: '160.00'},
					recentPayments: rows.map(({bookingDate}, index) => ({date: bookingDate, amount: amounts[index]})),
					priceHistory: null,
					monthlyEquivalent: '160.00',
					flags: ['HIGHER_THAN_USUAL'],
				}),
			]);
			expect(paid.monthlyTotal).toBe('160.00');
			expect(paid.thisMonth).toEqual({month: '2026-10', paid: '160.00', remaining: '0.00'});
			const next = await read('2026-11-02');
			expect(next.series).toEqual([expect.objectContaining({monthlyEquivalent: '78.50'})]);
			expect(next.monthlyTotal).toBe('78.50');
			expect(next.thisMonth).toEqual({month: '2026-11', paid: '0.00', remaining: '78.50'});
			const late = await read('2026-11-08');
			expect(late.series).toEqual([expect.objectContaining({flags: expect.arrayContaining(['LATE'])})]);
			expect(late.thisMonth).toEqual({month: '2026-11', paid: '0.00', remaining: '78.50'});
			const summary = async () =>
				(await fresh.agent.get('/recurring-series/summary').query({asOf: AS_OF}).expect(200)).body;
			expect(await summary()).toMatchObject({
				expenseMonthlyTotal: '160.00',
				upcoming: [expect.objectContaining({typicalAmount: '78.50', amountKind: 'VARIABLE'})],
				flagged: [expect.objectContaining({name: 'Example Energy', flags: ['HIGHER_THAN_USUAL']})],
			});
			await hide(fresh.agent, paid.series[0].key).expect(204);
			expect(await summary()).toMatchObject({upcoming: [], flagged: []});
		} finally {
			await fixtures.connections.delete(connection.id);
		}
	});

	it('gives a fixed price its price history from every payment, one run per price, oldest first', async () => {
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {connection, bankAccount: bank} = fresh;
		try {
			const prices = [
				...Array<string>(4).fill('4.99'),
				'9.98',
				...Array<string>(5).fill('4.99'),
				...Array<string>(3).fill('5.99'),
				'6.04',
				...Array<string>(4).fill('5.99'),
				...Array<string>(6).fill('6.59'),
			];
			await fixtures.createTransactions(
				bank,
				prices.map((price, week) =>
					bookedRow(new Date(Date.UTC(2026, 4, 1 + 7 * week)).toISOString().slice(0, 10), `-${price}`, {
						counterpartyName: 'Example Delivery',
						description: 'Example Delivery',
					}),
				),
			);
			const {series} = (await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200)).body
				.expenses as ListBody;
			expect(series).toEqual([
				expect.objectContaining({
					name: 'Example Delivery',
					cadence: 'WEEKLY',
					amountKind: 'FIXED',
					typicalAmount: '6.59',
					priceHistory: [
						{amount: '4.99', from: '2026-05-01', to: '2026-07-03', count: 10},
						{amount: '5.99', from: '2026-07-10', to: '2026-08-28', count: 8},
						{amount: '6.59', from: '2026-09-04', to: '2026-10-09', count: 6},
					],
				}),
			]);
		} finally {
			await fixtures.connections.delete(connection.id);
		}
	});

	it('gives each counted series this month’s payments, what is still due and next month’s payments, and totals them', async () => {
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const {connection, bankAccount: bank} = fresh;
		try {
			await fixtures.createTransactions(bank, [
				...MONTHS.slice(0, 5).map((month) =>
					bookedRow(`${month}-28`, '-30.00', {
						counterpartyName: 'Example Water',
						description: 'Example Water',
					}),
				),
				...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((month, index) =>
					bookedRow(`${month}-01`, '-20.00', {
						counterpartyName: 'Example Club',
						description: 'Example Club',
						...(index === 0 ? {amountInBaseCurrency: null} : {}),
					}),
				),
				...MONTHS.slice(1).map((month) =>
					bookedRow(`${month}-20`, '-40.00', {
						counterpartyName: 'Example Internet',
						description: 'Example Internet',
					}),
				),
				...[...MONTHS.slice(1).map((month) => `${month}-01`), '2026-10-29'].map((date) =>
					bookedRow(date, '-50.00', {counterpartyName: 'Example Rentals', description: 'Example Rentals'}),
				),
			]);
			const read = async (asOf = '2026-11-01') =>
				(
					(await fresh.agent.get('/recurring-series').query({asOf}).expect(200)).body as {
						expenses: ListBody & {series: (SeriesBody & {thisMonth: unknown; nextMonth: unknown})[]};
					}
				).expenses;
			const expenses = await read();

			expect(byName(expenses.series, 'Example Water')).toEqual([
				expect.objectContaining({status: 'ACTIVE', flags: ['LATE'], nextExpectedDate: '2026-10-28'}),
			]);
			expect(byName(expenses.series, 'Example Club')).toEqual([
				expect.objectContaining({status: 'ACTIVE', monthlyEquivalent: null}),
			]);
			expect(byName(expenses.series, 'Example Water')[0].thisMonth).toEqual({
				paid: [],
				due: [
					{date: '2026-10-28', amount: '30.00', late: true},
					{date: '2026-11-28', amount: '30.00', late: false},
				],
			});
			expect(byName(expenses.series, 'Example Club')[0].thisMonth).toEqual({
				paid: [{date: '2026-11-01', amount: '20.00'}],
				due: [],
			});
			expect(byName(expenses.series, 'Example Internet')[0].thisMonth).toEqual({
				paid: [],
				due: [{date: '2026-11-20', amount: '40.00', late: false}],
			});
			expect(byName(expenses.series, 'Example Rentals')[0].thisMonth).toEqual({
				paid: [{date: '2026-10-29', amount: '50.00'}],
				due: [],
			});
			expect(byName((await read('2026-10-31')).series, 'Example Rentals')[0]).toMatchObject({
				thisMonth: {paid: [{date: '2026-10-01', amount: '50.00'}], due: []},
				nextMonth: {paid: [{date: '2026-10-29', amount: '50.00'}], due: []},
			});
			expect(expenses.thisMonth).toEqual({month: '2026-11', paid: '70.00', remaining: '100.00'});

			const nextMonth = (name: string) => byName(expenses.series, name)[0].nextMonth;
			expect(nextMonth('Example Water')).toEqual({
				paid: [],
				due: [{date: '2026-12-28', amount: '30.00', late: false}],
			});
			expect(nextMonth('Example Club')).toEqual({
				paid: [],
				due: [{date: '2026-12-01', amount: null, late: false}],
			});
			expect(nextMonth('Example Internet')).toEqual({
				paid: [],
				due: [{date: '2026-12-20', amount: '40.00', late: false}],
			});
			expect(nextMonth('Example Rentals')).toEqual({
				paid: [],
				due: [{date: '2026-12-01', amount: '50.00', late: false}],
			});
			expect(expenses.nextMonth).toEqual({month: '2026-12', remaining: '120.00'});

			await hide(fresh.agent, byName(expenses.series, 'Example Internet')[0].key).expect(204);
			const afterHide = await read();
			expect(byName(afterHide.series, 'Example Internet')).toEqual([
				expect.objectContaining({hidden: true, thisMonth: null, nextMonth: null}),
			]);
			expect(afterHide.thisMonth).toEqual({month: '2026-11', paid: '70.00', remaining: '60.00'});
			expect(afterHide.nextMonth).toEqual({month: '2026-12', remaining: '80.00'});
		} finally {
			await fixtures.connections.delete(connection.id);
		}

		const yearEnd = await createBankingOwner(app, {baseCurrency: 'EUR'});
		try {
			const thursdays = Array.from({length: 12}, (_, week) => {
				const date = new Date(Date.UTC(2026, 9, 1 + week * 7));
				return date.toISOString().slice(0, 10);
			});
			await fixtures.createTransactions(yearEnd.bankAccount, [
				...thursdays.map((date) =>
					bookedRow(date, '-10.00', {counterpartyName: 'Example Lessons', description: 'Example Lessons'}),
				),
				...['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) =>
					bookedRow(`${month}-15`, '-25.00', {
						counterpartyName: 'Example Phone',
						description: 'Example Phone',
					}),
				),
				...['2026-04-10', '2026-07-10', '2026-10-10'].map((date) =>
					bookedRow(date, '-90.00', {counterpartyName: 'Example Insurer', description: 'Example Insurer'}),
				),
				...['2026-05-03', '2026-08-03', '2026-11-03'].map((date) =>
					bookedRow(date, '-60.00', {counterpartyName: 'Example Garden', description: 'Example Garden'}),
				),
			]);
			const {expenses: december} = (
				await yearEnd.agent.get('/recurring-series').query({asOf: '2026-12-20'}).expect(200)
			).body as {expenses: ListBody & {series: (SeriesBody & {thisMonth: unknown; nextMonth: unknown})[]}};
			const january = (name: string) => byName(december.series, name)[0];
			expect(january('Example Lessons')).toMatchObject({
				cadence: 'WEEKLY',
				thisMonth: {
					paid: ['2026-12-03', '2026-12-10', '2026-12-17'].map((date) => ({date, amount: '10.00'})),
					due: [
						{date: '2026-12-24', amount: '10.00', late: false},
						{date: '2026-12-31', amount: '10.00', late: false},
					],
				},
				nextMonth: {
					paid: [],
					due: ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'].map((date) => ({
						date,
						amount: '10.00',
						late: false,
					})),
				},
			});
			expect(january('Example Phone')).toMatchObject({
				cadence: 'MONTHLY',
				nextMonth: {paid: [], due: [{date: '2027-01-15', amount: '25.00', late: false}]},
			});
			expect(january('Example Insurer')).toMatchObject({
				cadence: 'QUARTERLY',
				nextMonth: {paid: [], due: [{date: '2027-01-10', amount: '90.00', late: false}]},
			});
			expect(january('Example Garden')).toMatchObject({cadence: 'QUARTERLY', nextMonth: {paid: [], due: []}});
			expect(december.nextMonth).toEqual({month: '2027-01', remaining: '155.00'});
		} finally {
			await fixtures.connections.delete(yearEnd.connection.id);
		}
	});

	it('judges every read of a bill at the day the data counts through: a payment due after that day waits on the list, in expected payments and on its transaction, a payment made on that day counts as paid, the payment is late once the data passes its due day, and the bill ends when its data is out of date', async () => {
		const asOf = '2026-11-19';
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		try {
			const upToDate = await fixtures.createBankAccount(fresh.connection, {
				transactionsFetchedThrough: asOf,
			});
			const streamingRows = await fixtures.createTransactions(upToDate, [
				...MONTHS.map((month) =>
					bookedRow(`${month}-05`, '-50.00', {
						counterpartyName: 'Example Streaming',
						description: 'Example Streaming',
					}),
				),
				bookedRow('2026-11-06', '-50.00', {
					transactionDate: '2026-11-05',
					counterpartyName: 'Example Streaming',
					description: 'Example Streaming',
				}),
			]);
			const housingRows = await fixtures.createTransactions(
				fresh.bankAccount,
				MONTHS.map((month) =>
					bookedRow(`${month}-01`, '-1200.00', {
						counterpartyName: 'Example Housing',
						description: 'Example Housing',
					}),
				),
			);
			const readWithDataThrough = async (fetchedThrough: string) => {
				await fixtures.bankAccounts.update(
					{id: fresh.bankAccount.id},
					{transactionsFetchedThrough: fetchedThrough},
				);
				const {expenses, scope} = (await fresh.agent.get('/recurring-series').query({asOf}).expect(200))
					.body as ScopedRecurringSeriesLists & {
					expenses: ListBody & {series: (SeriesBody & {thisMonth: unknown})[]};
				};
				const expectedPayments = (
					await fresh.agent
						.get('/recurring-series/expected')
						.query({asOf, from: '2026-11-01', to: '2026-11-30'})
						.expect(200)
				).body as ScopedRecurringExpectedPayments;
				const detail = await recurring(fresh.agent, housingRows.at(-1)!.id, asOf);
				const streamingDetail = await recurring(fresh.agent, streamingRows.at(-1)!.id, asOf);
				const housing = byName(expenses.series, 'Example Housing');
				expect(detail && {status: detail.status, nextExpectedDate: detail.nextExpectedDate}).toEqual({
					status: housing[0].status,
					nextExpectedDate: housing[0].nextExpectedDate,
				});
				return {
					housing,
					streaming: byName(expenses.series, 'Example Streaming').map(({thisMonth}) => thisMonth),
					thisMonth: expenses.thisMonth,
					expected: expectedPayments.payments.map(({date, series}) => `${date} ${series.name}`),
					streamingDetail: streamingDetail?.payments.map(({bookingDate}) => bookingDate),
					scope: {
						list: {from: scope.from, through: scope.through, bankAccountIds: scope.bankAccountIds.length},
						expected: {through: expectedPayments.scope.through},
					},
				};
			};
			const streamingPaid = [{paid: [{date: '2026-11-06', amount: '50.00'}], due: []}];

			expect(await readWithDataThrough('2026-10-28')).toEqual({
				housing: [
					expect.objectContaining({
						status: 'ACTIVE',
						flags: [],
						nextExpectedDate: '2026-11-01',
						thisMonth: {paid: [], due: [{date: '2026-11-01', amount: '1200.00', late: false}]},
					}),
				],
				streaming: [{paid: [], due: [{date: '2026-11-05', amount: '50.00', late: false}]}],
				thisMonth: {month: '2026-11', paid: '0.00', remaining: '1250.00'},
				expected: ['2026-11-01 Example Housing', '2026-11-05 Example Streaming'],
				streamingDetail: ['2026-10-05', '2026-09-05', '2026-08-05'],
				scope: {
					list: {from: '2026-11-01', through: null, bankAccountIds: 2},
					expected: {through: '2026-10-28'},
				},
			});
			expect(await readWithDataThrough('2026-11-05')).toEqual({
				housing: [
					expect.objectContaining({
						status: 'ACTIVE',
						flags: ['LATE'],
						thisMonth: {paid: [], due: [{date: '2026-11-01', amount: '1200.00', late: true}]},
					}),
				],
				streaming: streamingPaid,
				thisMonth: {month: '2026-11', paid: '50.00', remaining: '1200.00'},
				expected: ['2026-11-01 Example Housing'],
				streamingDetail: ['2026-11-06', '2026-10-05', '2026-09-05'],
				scope: {
					list: {from: '2026-11-01', through: '2026-11-05', bankAccountIds: 2},
					expected: {through: '2026-11-05'},
				},
			});
			expect(await readWithDataThrough('2026-10-01')).toEqual({
				housing: [expect.objectContaining({status: 'ENDED', flags: [], thisMonth: null})],
				streaming: streamingPaid,
				thisMonth: {month: '2026-11', paid: '50.00', remaining: '0.00'},
				expected: [],
				streamingDetail: ['2026-11-06', '2026-10-05', '2026-09-05'],
				scope: {
					list: {from: '2026-11-01', through: asOf, bankAccountIds: 2},
					expected: {through: asOf},
				},
			});
		} finally {
			await fixtures.connections.delete(fresh.connection.id);
		}
	});

	it('expects each counted series’ payments between two dates once, across three calendar months', async () => {
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const named = (name: string) => ({counterpartyName: name, description: name});
		const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01'];
		try {
			await fixtures.createTransactions(fresh.bankAccount, [
				...['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'].map((date) =>
					bookedRow(date, '-40.00', named('Example Power')),
				),
				...Array.from({length: 10}, (_, week) =>
					bookedRow(
						new Date(Date.UTC(2026, 10, 26 + week * 7)).toISOString().slice(0, 10),
						'-10.00',
						named('Example Lessons'),
					),
				),
				...[...months.map((month) => `${month}-01`), '2027-01-29'].map((date) =>
					bookedRow(date, '-500.00', named('Example Rentals')),
				),
				...months.slice(0, 5).map((month) => bookedRow(`${month}-28`, '-30.00', named('Example Water'))),
				...months.map((month) => bookedRow(`${month}-15`, '-20.00', named('Example Internet'))),
				...months.slice(0, 4).map((month) => bookedRow(`${month}-10`, '-15.00', named('Example Magazine'))),
				...months.map((month) =>
					bookedRow(`${month}-25`, '2500.00', {...named('Example Employer'), category: 'INCOME'}),
				),
			]);
			const expected = async (query: object) =>
				(await fresh.agent.get('/recurring-series/expected').query(query).expect(200))
					.body as RecurringExpectedPayments;
			const range = {asOf: '2027-02-01', from: '2027-02-01', to: '2027-04-01'};
			const {expenses} = await lists(fresh.agent, range.asOf);
			expect(byName(expenses.series, 'Example Power')[0]).toMatchObject({
				thisMonth: {paid: [], due: [{date: '2027-02-28', amount: '40.00', late: false}]},
				nextMonth: {paid: [], due: [{date: '2027-03-31', amount: '40.00', late: false}]},
			});
			await hide(fresh.agent, byName(expenses.series, 'Example Internet')[0].key).expect(204);

			const answer = await expected(range);

			const dates = answer.payments.map(({date}) => date);
			expect(dates).toEqual([...dates].sort());
			expect(answer.payments.map(({date, amount, series}) => [date, series.name, amount]).sort()).toEqual(
				[
					['2027-02-28', 'Example Power', '40.00'],
					['2027-03-31', 'Example Power', '40.00'],
					...['02-04', '02-11', '02-18', '02-25', '03-04', '03-11', '03-18', '03-25', '04-01'].map((day) => [
						`2027-${day}`,
						'Example Lessons',
						'10.00',
					]),
					['2027-03-01', 'Example Rentals', '500.00'],
					['2027-04-01', 'Example Rentals', '500.00'],
					['2027-02-28', 'Example Water', '30.00'],
					['2027-03-28', 'Example Water', '30.00'],
					['2027-02-25', 'Example Employer', '2500.00'],
					['2027-03-25', 'Example Employer', '2500.00'],
				].sort(),
			);
			expect(answer).toMatchObject({
				...{from: range.from, to: range.to},
				expenseTotal: '1230.00',
				incomeTotal: '5000.00',
				baseCurrency: 'EUR',
			});
			expect(answer.payments.find(({series}) => series.name === 'Example Water')?.series).toMatchObject({
				direction: 'EXPENSE',
				nextExpectedDate: '2027-01-28',
				flags: ['LATE'],
			});
			expect(answer.payments.find(({series}) => series.name === 'Example Employer')?.series).toMatchObject({
				direction: 'INCOME',
			});
			const year = await expected({...range, to: '2028-02-01'});
			expect(year.payments.map(({date, series}) => [date, series.name])).toContainEqual([
				'2028-01-31',
				'Example Power',
			]);
		} finally {
			await fixtures.connections.delete(fresh.connection.id);
		}
	});

	it('expects a payment due after asOf even when it is already booked', async () => {
		const fresh = await createBankingOwner(app, {baseCurrency: 'EUR'});
		try {
			await fixtures.createTransactions(
				fresh.bankAccount,
				['2026-10-15', '2026-11-15', '2026-12-15', '2027-01-15'].map((date) =>
					bookedRow(date, '-40.00', {counterpartyName: 'Example Power', description: 'Example Power'}),
				),
			);
			const {body} = await fresh.agent
				.get('/recurring-series/expected')
				.query({asOf: '2027-01-10', from: '2027-01-10', to: '2027-02-20'})
				.expect(200);
			expect((body as RecurringExpectedPayments).payments.map(({date, series}) => [date, series.name])).toEqual([
				['2027-01-15', 'Example Power'],
				['2027-02-15', 'Example Power'],
			]);
		} finally {
			await fixtures.connections.delete(fresh.connection.id);
		}
	});

	it.each([
		[
			'an end before the start',
			{from: '2027-02-01', to: '2027-01-31'},
			"The end date can't be before the start date.",
		],
		['more than 366 days', {from: '2027-02-01', to: '2028-02-02'}, 'The range can cover at most 366 days.'],
	])('refuses expected payments for a range with %s', async (_case, range, rule) => {
		const {body} = await ownerAgent
			.get('/recurring-series/expected')
			.query({asOf: '2027-02-01', ...range})
			.expect(400);
		expect(body).toMatchObject({code: 'invalid_request', fields: [{field: 'to', rule}]});
	});

	it('summarizes counted bills and income with the next payments due', async () => {
		const summary = async (asOf = AS_OF) =>
			(await ownerAgent.get('/recurring-series/summary').query({asOf}).expect(200)).body as {
				expenseMonthlyTotal: string;
				incomeMonthlyTotal: string;
				upcoming: {
					key: string;
					name: string;
					direction: string;
					nextExpectedDate: string;
					typicalAmount: string;
				}[];
				flagged: {key: string}[];
				expenseUnconvertedCount: number;
				incomeUnconvertedCount: number;
				baseCurrency: string | null;
			};
		const [{expenses, income, scope}, result] = [await lists(ownerAgent), await summary()];
		expect(scope).toMatchObject({from: `${AS_OF.slice(0, 7)}-01`, through: null});
		expect(scope.bankAccountIds).toContain(ownerBankAccount.id);
		expect(result).toMatchObject({
			scope,
			expenseMonthlyTotal: expenses.monthlyTotal,
			incomeMonthlyTotal: income.monthlyTotal,
			expenseThisMonth: expenses.thisMonth,
			incomeThisMonth: income.thisMonth,
			expenseUnconvertedCount: expenses.unconvertedCount,
			incomeUnconvertedCount: income.unconvertedCount,
			baseCurrency: 'EUR',
		});
		const due = [...expenses.series, ...income.series]
			.filter(({hidden, status}) => !hidden && status === 'ACTIVE')
			.sort((a, b) => a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.key.localeCompare(b.key))
			.slice(0, 3);
		expect(due).toHaveLength(3);
		expect(result.upcoming.map(({key}) => key)).toEqual(due.map(({key}) => key));
		expect(result.upcoming[0]).toEqual({
			key: due[0].key,
			name: due[0].name,
			direction: 'EXPENSE',
			nextExpectedDate: due[0].nextExpectedDate,
			typicalAmount: due[0].typicalAmount,
			amountKind: due[0].amountKind,
			currency: due[0].currency,
			category: due[0].category,
			merchantLogoUrl: due[0].merchantLogoUrl,
			flags: due[0].flags,
		});
		expect(result.flagged.map(({key}) => key)).toEqual(
			expenses.series
				.filter(({hidden, status, flags}) => !hidden && status === 'ACTIVE' && flags.length > 0)
				.map(({key}) => key),
		);

		await hide(ownerAgent, due[0].key).expect(204);
		const hidden = await summary();
		expect(hidden.upcoming.map(({key}) => key)).not.toContain(due[0].key);
		expect(parseCents(hidden.expenseMonthlyTotal)).toBeLessThan(parseCents(result.expenseMonthlyTotal));
		await hide(ownerAgent, due[0].key, false).expect(204);

		const unconverted = await fixtures.createTransactions(
			ownerBankAccount,
			monthly('19', '900.00', 'Example Foreign Payroll', {currency: 'USD', amountInBaseCurrency: null}),
		);
		expect(await summary()).toMatchObject({
			expenseUnconvertedCount: result.expenseUnconvertedCount,
			incomeUnconvertedCount: result.incomeUnconvertedCount + 1,
		});
		await fixtures.transactions.delete(unconverted.map(({id}) => id));

		expect((await otherAgent.get('/recurring-series/summary').query({asOf: AS_OF}).expect(200)).body).toMatchObject(
			{
				upcoming: [expect.objectContaining({name: 'Example Club'})],
			},
		);
		await ownerAgent.get('/recurring-series/summary').expect(400);
	});
});
