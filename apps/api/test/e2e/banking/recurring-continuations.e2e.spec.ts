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

describe('Recurring series continuations', () => {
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

	describe('automatic continuations', () => {
		type Continuation = {
			previousName: string;
			previousFirstDate: string;
			previousLastDate: string;
			linked: boolean;
		} | null;
		type LinkSeries = SeriesBody & {continuation: Continuation; firstDate: string; lastDate: string};

		async function renamedPlan(newerAmount = '-25.00') {
			const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
			const freshOwner = (await app.get(AccountService).findByEmail(fresh.credentials.email))!;
			const connection = await fixtures.createConnection(freshOwner);
			const [first, second] = [
				await fixtures.createBankAccount(connection),
				await fixtures.createBankAccount(connection),
			];
			const older = await fixtures.createTransactions(
				first,
				['2026-01-11', '2026-02-11', '2026-03-11'].map((date) =>
					bookedRow(date, '-24.00', {counterpartyName: 'Example Motion Ltd', description: null}),
				),
			);
			const newer = await fixtures.createTransactions(
				second,
				['2026-07-12', '2026-08-12', '2026-09-12', '2026-10-12'].map((date) =>
					bookedRow(date, newerAmount, {counterpartyName: 'Example Motion Exampletown', description: null}),
				),
			);
			const read = async () =>
				(await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200)).body.expenses as Omit<
					Awaited<ReturnType<typeof list>>,
					'series'
				> & {series: LinkSeries[]};
			const drill = async (key: string) =>
				(
					await fresh.agent
						.get('/bank-transactions')
						.query({filter: {recurringSeriesKey: key}, pagination: {pageIndex: 0, pageSize: 50}})
						.expect(200)
				).body.transactions
					.map(({id}: {id: string}) => id)
					.sort();
			const link = (key: string, linked: boolean) =>
				fresh.agent.patch(`/recurring-series/${key}/continuation`).send({linked});
			return {fresh, freshOwner, connection, first, older, newer, read, drill, link};
		}

		const sorted = (rows: {id: string}[]) => rows.map(({id}) => id).sort();

		it('links a renamed history automatically, and unlinks or links it again on request', async () => {
			const {fresh, freshOwner, connection, older, newer, read, drill, link} = await renamedPlan();
			try {
				const ids = [...older, ...newer].map(({id}) => id);
				const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
				const linked = await read();
				expect(linked.series).toEqual([
					expect.objectContaining({
						name: 'Example Motion Exampletown',
						transactionCount: 7,
						firstDate: '2026-01-11',
						lastDate: '2026-10-12',
						typicalAmount: '25.00',
						nextExpectedDate: '2026-11-12',
						status: 'ACTIVE',
						hidden: false,
						continuation: {
							previousName: 'Example Motion Ltd',
							previousFirstDate: '2026-01-11',
							previousLastDate: '2026-03-11',
							linked: true,
						},
					}),
				]);
				expect(linked.monthlyTotal).toBe('25.00');
				const [joined] = linked.series;
				expect(await drill(joined.key)).toEqual([...ids].sort());
				for (const row of [older[0], newer[0]]) {
					expect(await recurring(fresh.agent, row.id)).toEqual({
						key: joined.key,
						cadence: joined.cadence,
						status: 'ACTIVE',
						nextExpectedDate: joined.nextExpectedDate,
						payments: await payments(newer.slice(-3).reverse()),
					});
				}
				await link(joined.key, true).expect(404);

				await link(joined.key, false).expect(204);
				const unlinked = await read();
				const [previous] = byName(unlinked.series, 'Example Motion Ltd');
				const [current] = byName(unlinked.series, 'Example Motion Exampletown');
				expect(unlinked.series).toHaveLength(2);
				expect(previous).toMatchObject({status: 'ENDED', transactionCount: 3, continuation: null});
				expect(current).toMatchObject({
					status: 'ACTIVE',
					transactionCount: 4,
					continuation: {
						previousName: 'Example Motion Ltd',
						previousFirstDate: '2026-01-11',
						previousLastDate: '2026-03-11',
						linked: false,
					},
				});
				expect(unlinked.monthlyTotal).toBe('25.00');
				expect(await drill(previous.key)).toEqual(sorted(older));
				expect(await drill(current.key)).toEqual(sorted(newer));
				expect(await recurring(fresh.agent, older[0].id)).toEqual({
					key: previous.key,
					cadence: previous.cadence,
					status: 'ENDED',
					nextExpectedDate: previous.nextExpectedDate,
					payments: await payments([...older].reverse()),
				});
				expect(await recurring(fresh.agent, newer[0].id)).toMatchObject({
					key: current.key,
					status: 'ACTIVE',
					payments: await payments(newer.slice(-3).reverse()),
				});
				const unlinks: Repository<RecurringContinuationUnlink> = app.get(
					getRepositoryToken(RecurringContinuationUnlink),
				);
				expect(await unlinks.findBy({accountId: freshOwner.id})).toEqual([
					expect.objectContaining({
						olderTransactionIds: older.map(({id}) => id),
						newerTransactionIds: newer.map(({id}) => id),
					}),
				]);
				await link(current.key, false).expect(404);

				await link(joined.key, true).expect(204);
				expect((await read()).series).toEqual([
					expect.objectContaining({key: joined.key, transactionCount: 7}),
				]);
				await link(joined.key, false).expect(204);

				for (const key of [current.key, previous.key]) {
					await link(key, true).expect(204);
					expect((await read()).series).toEqual([
						expect.objectContaining({
							key: joined.key,
							transactionCount: 7,
							continuation: expect.objectContaining({linked: true}),
						}),
					]);
					if (key === current.key) await link(joined.key, false).expect(204);
				}
				expect(await unlinks.countBy({accountId: freshOwner.id})).toBe(0);

				expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
				await ownerAgent
					.patch(`/recurring-series/${joined.key}/continuation`)
					.send({linked: false})
					.expect(404);
				await link('not-a-key', false).expect(400);
				await link(joined.key, 'MAYBE' as never).expect(400);
				await fresh.agent.patch(`/recurring-series/${joined.key}/continuation`).send({}).expect(400);
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});

		it.each([1, 2])('continues established rent with %i new-name payments and a durable unlink', async (count) => {
			const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
			const freshOwner = (await app.get(AccountService).findByEmail(fresh.credentials.email))!;
			const connection = await fixtures.createConnection(freshOwner);
			const bank = await fixtures.createBankAccount(connection);
			const oldName = 'Transfer to ALEX-JO EXAMPLE';
			const newName = 'Alex Example';
			const older = await fixtures.createTransactions(
				bank,
				['2035-12-11', '2036-01-11', '2036-02-11', '2036-03-11'].map((date, index) =>
					bookedRow(date, index === 0 ? '-420.00' : '-480.00', {
						counterpartyName: null,
						description: oldName,
						transactionType: 'TRANSFER',
						category: 'HOUSING_AND_UTILITIES',
					}),
				),
			);
			const newer = await fixtures.createTransactions(
				bank,
				['2036-04-11', '2036-05-11'].slice(0, count).map((date) =>
					bookedRow(date, '-480.00', {
						counterpartyName: newName,
						displayDescription: newName,
						description: 'Example rent',
						transactionType: 'TRANSFER',
						category: 'HOUSING_AND_UTILITIES',
					}),
				),
			);
			const asOf = count === 1 ? '2036-04-17' : '2036-05-12';
			const due = count === 1 ? '2036-05-11' : '2036-06-11';
			const read = async (date = asOf) =>
				(await fresh.agent.get('/recurring-series').query({asOf: date}).expect(200)).body.expenses as Omit<
					ListBody,
					'series'
				> & {series: LinkSeries[]};
			const link = (key: string, linked: boolean) =>
				fresh.agent.patch(`/recurring-series/${key}/continuation`).send({linked});
			const drill = async (key: string) => {
				const result = await fresh.agent
					.get('/bank-transactions')
					.query({filter: {recurringSeriesKey: key}, pagination: {pageIndex: 0, pageSize: 50}})
					.expect(200);
				expect(result.body.total).toBe(result.body.transactions.length);
				return result.body.transactions.map(({id}: {id: string}) => id).sort();
			};
			const unlinks: Repository<RecurringContinuationUnlink> = app.get(
				getRepositoryToken(RecurringContinuationUnlink),
			);
			const snapshots: Repository<RecurringSnapshot> = app.get(getRepositoryToken(RecurringSnapshot));
			const billIds = [...older, ...newer].map(({id}) => id);
			const extras = await fixtures.createTransactions(
				bank,
				['2036-01-18', '2036-02-24', '2036-03-19', '2036-04-02'].map((date, index) =>
					bookedRow(date, `-${13 + index * 7}.00`, {
						counterpartyName: index % 2 ? newName : null,
						description: index % 2 ? 'Example shared purchase' : oldName,
						transactionType: 'TRANSFER',
						category: index % 2 ? 'SHOPPING' : 'TRANSFER_OUT',
					}),
				),
			);
			const sourceIds = [...billIds, ...extras.map(({id}) => id)];
			const source = await fixtures.transactions.find({where: {id: In(sourceIds)}, order: {id: 'ASC'}});
			try {
				const linked = await read();
				expect(linked.series).toEqual([
					expect.objectContaining({
						name: newName,
						cadence: 'MONTHLY',
						amountKind: 'FIXED',
						typicalAmount: '480.00',
						latestAmount: '480.00',
						monthlyEquivalent: '480.00',
						transactionCount: older.length + count,
						firstDate: '2035-12-11',
						lastDate: newer.at(-1)!.bookingDate,
						nextExpectedDate: due,
						status: 'ACTIVE',
						flags: [],
						hidden: false,
						continuation: {
							previousName: oldName,
							previousFirstDate: '2035-12-11',
							previousLastDate: '2036-03-11',
							linked: true,
						},
					}),
				]);
				const joined = linked.series[0];
				expect(linked.monthlyTotal).toBe('480.00');
				expect(await recurring(fresh.agent, older[0].id, asOf)).toEqual({
					key: joined.key,
					cadence: joined.cadence,
					status: 'ACTIVE',
					nextExpectedDate: due,
					payments: await payments([...older, ...newer].slice(-3).reverse()),
				});
				for (const extra of extras) expect(await recurring(fresh.agent, extra.id, asOf)).toBeNull();
				expect(await drill(joined.key)).toEqual([...billIds].sort());
				const inputVersion = (await snapshots.findOneByOrFail({accountId: freshOwner.id})).inputVersion;
				await fixtures.transactions.update(
					{id: In(older.map(({id}) => id))},
					{counterpartyIban: 'NL91ABNA0417164300'},
				);
				await fixtures.transactions.update(
					{id: In(newer.map(({id}) => id))},
					{counterpartyIban: 'DE89370400440532013000'},
				);
				expect((await read()).series.every(({continuation}) => continuation === null)).toBe(true);
				expect((await snapshots.findOneByOrFail({accountId: freshOwner.id})).inputVersion).not.toBe(
					inputVersion,
				);
				await fixtures.transactions.update({id: In(sourceIds)}, {counterpartyIban: null});
				for (const {id, updatedAt} of source) await fixtures.transactions.update({id}, {updatedAt});
				expect(await read()).toEqual(linked);
				const summary = (await fresh.agent.get('/recurring-series/summary').query({asOf}).expect(200)).body;
				expect(summary).toMatchObject({
					expenseMonthlyTotal: '480.00',
					upcoming: [
						expect.objectContaining({key: joined.key, typicalAmount: '480.00', nextExpectedDate: due}),
					],
				});
				expect((await read(due.replace('-11', '-16'))).series[0]).toMatchObject({
					status: 'ACTIVE',
					flags: ['LATE'],
				});
				expect(await read(due.replace('-11', '-17'))).toMatchObject({
					monthlyTotal: '0.00',
					series: [expect.objectContaining({status: 'ENDED', flags: []})],
				});
				await ownerAgent
					.patch(`/recurring-series/${joined.key}/continuation`)
					.send({linked: false})
					.expect(404, refusal(404, 'recurring_not_found'));
				await ownerAgent
					.get('/bank-transactions')
					.query({filter: {recurringSeriesKey: joined.key}})
					.expect(404, refusal(404, 'recurring_not_found'));
				await link(joined.key, false).expect(204);
				const split = await read();
				expect(split.series).toHaveLength(2);
				const current = byName(split.series, newName)[0];
				expect(current).toMatchObject({
					transactionCount: count,
					status: 'ACTIVE',
					continuation: expect.objectContaining({linked: false}),
				});
				expect(await drill(current.key)).toEqual(sorted(newer));
				expect(await drill(byName(split.series, oldName)[0].key)).toEqual(sorted(older));
				expect(split.monthlyTotal).toBe('480.00');
				const saved = await unlinks.findBy({accountId: freshOwner.id});
				expect(saved).toEqual([
					expect.objectContaining({
						olderTransactionIds: older.map(({id}) => id),
						newerTransactionIds: newer.map(({id}) => id),
					}),
				]);
				const conflict = await fixtures.createTransaction(
					bank,
					bookedRow(newer[0].bookingDate!, '-480.00', {
						counterpartyName: newName,
						displayDescription: newName,
						description: 'Example rent',
						transactionType: 'TRANSFER',
						category: 'HOUSING_AND_UTILITIES',
					}),
				);
				const conflicted = await read();
				expect(byName(conflicted.series, oldName)).toEqual([
					expect.objectContaining({transactionCount: older.length}),
				]);
				expect(conflicted.series.every(({continuation}) => continuation === null)).toBe(true);
				expect(await unlinks.findBy({accountId: freshOwner.id})).toEqual(saved);
				await link(current.key, true).expect(404, refusal(404, 'recurring_not_found'));
				await fixtures.transactions.delete(conflict.id);
				expect(await read()).toEqual(split);
				await snapshots.update({accountId: freshOwner.id}, {rulesVersion: 'previous-rules'});
				expect(await read()).toEqual(split);
				expect((await snapshots.findOneByOrFail({accountId: freshOwner.id})).rulesVersion).toBe(
					RECURRING_DETECTION_RULES_VERSION,
				);
				const restarted = new RecurringSeriesService(
					fixtures.transactions,
					app.get(getRepositoryToken(RecurringSeriesHide)),
					unlinks,
					snapshots,
					app.get(MerchantLogoService),
					app.get(ReportScopeService),
				);
				expect((await restarted.list(freshOwner, asOf)).expenses).toEqual(split);
				const next = await fixtures.createTransaction(
					bank,
					bookedRow(due, '-480.00', {
						counterpartyName: newName,
						displayDescription: newName,
						description: 'Example rent',
						transactionType: 'TRANSFER',
						category: 'HOUSING_AND_UTILITIES',
					}),
				);
				const nextSource = await fixtures.transactions.findOneByOrFail({id: next.id});
				const extended = await read(due);
				expect(byName(extended.series, newName)).toEqual([
					expect.objectContaining({
						key: current.key,
						transactionCount: count + 1,
						continuation: expect.objectContaining({linked: false}),
					}),
				]);
				expect(await unlinks.findBy({accountId: freshOwner.id})).toEqual(saved);
				expect(await drill(current.key)).toEqual([...sorted(newer), next.id].sort());
				await link(current.key, true).expect(204);
				expect((await read(due)).series).toEqual([
					expect.objectContaining({
						transactionCount: older.length + count + 1,
						continuation: expect.objectContaining({linked: true}),
					}),
				]);
				expect(await unlinks.countBy({accountId: freshOwner.id})).toBe(0);
				expect(await fixtures.transactions.findOneByOrFail({id: next.id})).toEqual(nextSource);
				expect(await fixtures.transactions.find({where: {id: In(sourceIds)}, order: {id: 'ASC'}})).toEqual(
					source,
				);
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});

		it('hides a linked history as a whole, and unlinking keeps other series alone', async () => {
			const {connection, first, read, link, fresh} = await renamedPlan();
			try {
				await fixtures.createTransactions(
					first,
					monthly('20', '-9.00', 'Example Other Club', {description: null}),
				);
				const [joined] = byName((await read()).series, 'Example Motion Exampletown');
				expect(joined).toMatchObject({transactionCount: 7});
				expect((await read()).monthlyTotal).toBe('34.00');

				await hide(fresh.agent, joined.key).expect(204);
				const hidden = await read();
				expect(hidden.series.map(({name, hidden}) => [name, hidden])).toEqual([
					['Example Other Club', false],
					['Example Motion Exampletown', true],
				]);
				expect(hidden.monthlyTotal).toBe('9.00');

				await hide(fresh.agent, joined.key, false).expect(204);
				await link(joined.key, false).expect(204);
				const unlinked = await read();
				expect(unlinked.series.map(({name, hidden}) => [name, hidden]).sort()).toEqual([
					['Example Motion Exampletown', false],
					['Example Motion Ltd', false],
					['Example Other Club', false],
				]);
				expect(unlinked.monthlyTotal).toBe('34.00');
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});

		it('keeps one answer when two clients unlink at the same moment', async () => {
			const {freshOwner, connection, read, link} = await renamedPlan();
			try {
				const [joined] = byName((await read()).series, 'Example Motion Exampletown');
				const replies = await Promise.all([link(joined.key, false), link(joined.key, false)]);
				const [done, refused] = replies.sort((a, b) => a.status - b.status);
				expect(done.status).toBe(204);
				expect([refusal(409, 'recurring_changed'), refusal(404, 'recurring_not_found')]).toContainEqual(
					refused.body,
				);
				const unlinks: Repository<RecurringContinuationUnlink> = app.get(
					getRepositoryToken(RecurringContinuationUnlink),
				);
				expect(await unlinks.countBy({accountId: freshOwner.id})).toBe(1);
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});

		it('stops linking when an even older history makes the continuation ambiguous', async () => {
			const {connection, first, read, link} = await renamedPlan();
			try {
				const [joined] = byName((await read()).series, 'Example Motion Exampletown');
				await fixtures.createTransactions(
					first,
					['2025-08-10', '2025-09-10', '2025-10-10'].map((date) =>
						bookedRow(date, '-24.00', {counterpartyName: 'Example', description: null}),
					),
				);
				const {series} = await read();
				expect(
					[...series]
						.sort((a, b) => a.name.localeCompare(b.name))
						.map(({name, continuation}) => [name, continuation]),
				).toEqual([
					['Example', null],
					['Example Motion Exampletown', null],
					['Example Motion Ltd', null],
				]);
				await link(joined.key, false).expect(404);
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});

		it('links nothing when the later history’s price does not continue the earlier one', async () => {
			const {connection, read} = await renamedPlan('-71.00');
			try {
				const {series} = await read();
				expect(series.map(({continuation}) => continuation)).toEqual([null, null]);
				expect(series).toHaveLength(2);
			} finally {
				await fixtures.connections.delete(connection.id);
			}
		});
	});
});
