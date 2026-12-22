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

describe('Recurring series detection', () => {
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

	it('recognizes one payee across the bank’s name formats for a new owner with no setup', async () => {
		const httpServer = app.getHttpServer();
		const fresh = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const freshOwner = (await app.get(AccountService).findByEmail(fresh.credentials.email))!;
		const connection = await fixtures.createConnection(freshOwner);
		const bank = await fixtures.createBankAccount(connection);
		const newBank = await fixtures.createBankAccount(connection);
		try {
			const rows = await fixtures.createTransactions(
				bank,
				MONTHS.map((month, index) =>
					bookedRow(`${month}-05`, '-80.00', {
						category: 'EDUCATION',
						transactionType: 'TRANSFER',
						...(index < 3
							? {counterpartyName: null, description: 'To Example Academy'}
							: {counterpartyName: 'Example Academy', description: null}),
					}),
				),
			);
			const moved = await Promise.all(
				MONTHS.map((month, index) =>
					fixtures.createTransaction(
						index < 3 ? bank : newBank,
						bookedRow(`${month}-08`, '-12.00', {counterpartyName: 'Example Stream', description: null}),
					),
				),
			);
			const parallel = await fixtures.createTransactions(
				bank,
				monthly('16', '-30.00', 'Example Stream', {description: null}),
			);
			const ids = rows.map(({id}) => id);
			const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
			const read = async () =>
				(await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200)).body.expenses as Awaited<
					ReturnType<typeof list>
				>;

			const {series} = await read();
			expect(byName(series, 'Example Academy')).toEqual([
				expect.objectContaining({
					transactionCount: 6,
					monthlyEquivalent: '80.00',
					nextExpectedDate: '2026-11-05',
					anchorDay: 5,
					status: 'ACTIVE',
					hidden: false,
				}),
			]);
			expect(byName(series, 'Example Stream')).toEqual([
				expect.objectContaining({
					transactionCount: 6,
					monthlyEquivalent: '30.00',
					nextExpectedDate: '2026-11-16',
					anchorDay: 16,
				}),
				expect.objectContaining({
					transactionCount: 6,
					monthlyEquivalent: '12.00',
					nextExpectedDate: '2026-11-08',
					anchorDay: 8,
				}),
			]);
			const streamDrills = await Promise.all(
				byName(series, 'Example Stream').map(async ({key}) =>
					(
						await fresh.agent
							.get('/bank-transactions')
							.query({filter: {recurringSeriesKey: key}, pagination: {pageIndex: 0, pageSize: 50}})
							.expect(200)
					).body.transactions
						.map(({id}: {id: string}) => id)
						.sort(),
				),
			);
			expect(streamDrills).toEqual([parallel, moved].map((part) => part.map(({id}) => id).sort()));
			for (const part of [parallel, moved]) {
				const entry = byName(series, 'Example Stream')[
					streamDrills.findIndex((ids) => ids.includes(part[0].id))
				];
				const ledger = await fresh.agent
					.get('/bank-transactions')
					.query({filter: {recurringSeriesKey: entry.key}, pagination: {pageIndex: 0, pageSize: 5}})
					.expect(200);
				const lookup = await fresh.agent
					.get(`/bank-transactions/${part[0].id}/recurring`)
					.query({asOf: AS_OF})
					.expect(200);
				expect(lookup.body).toEqual({
					key: entry.key,
					cadence: entry.cadence,
					status: entry.status,
					nextExpectedDate: entry.nextExpectedDate,
					payments: ledger.body.transactions
						.slice(0, 3)
						.map(({id, transactionDate, bookingDate, amount, currency}: BankTransaction) => ({
							id,
							transactionDate,
							bookingDate,
							amount,
							currency,
						})),
				});
			}
			const [academy] = byName(series, 'Example Academy');
			const drill = await fresh.agent
				.get('/bank-transactions')
				.query({filter: {recurringSeriesKey: academy.key}, pagination: {pageIndex: 0, pageSize: 50}})
				.expect(200);
			expect(drill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual([...ids].sort());
			const totals = await fresh.agent
				.get('/bank-transactions/totals')
				.query({filter: {recurringSeriesKey: academy.key}})
				.expect(200);
			expect(totals.body).toMatchObject({count: rows.length, spending: '480.00', income: '0.00', net: '-480.00'});
			const laterTotals = await fresh.agent
				.get('/bank-transactions/totals')
				.query({filter: {recurringSeriesKey: academy.key, date: {from: '2026-08-01'}}})
				.expect(200);
			expect(laterTotals.body).toMatchObject({count: 3, spending: '240.00', income: '0.00', net: '-240.00'});
			await ownerAgent
				.get('/bank-transactions/totals')
				.query({filter: {recurringSeriesKey: academy.key}})
				.expect(404);
			expect((await read()).monthlyTotal).toBe('122.00');
			expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
			expect(byName((await list(ownerAgent)).series, 'Example Academy')).toEqual([]);
		} finally {
			await fixtures.connections.delete(connection.id);
		}
	});

	it('retail suggestions: excludes ordinary retail without banning weekly bills or income', async () => {
		const weeklyDates = ['2026-09-19', '2026-09-26', '2026-10-03'];
		const retail = await fixtures.createTransactions(ownerBankAccount, [
			...weeklyDates.map((date) =>
				bookedRow(date, '-8.00', {
					counterpartyName: 'Example Ordinary Grocery',
					description: 'Example Ordinary Grocery',
					category: 'GROCERIES',
				}),
			),
			...monthly('09', '-16.00', 'Example Ordinary Shop', {category: 'SHOPPING'}),
		]);
		const before = await list(ownerAgent);
		const venue = await fixtures.createTransactions(
			ownerBankAccount,
			[
				['2034-01-12', '-17.00'],
				['2034-04-12', '-41.00'],
				['2034-07-12', '-23.00'],
				['2034-10-12', '-59.00'],
				['2034-02-03', '-11.00'],
				['2034-02-05', '-79.00'],
				['2034-05-20', '-37.00'],
				['2034-08-25', '-97.00'],
				['2034-09-02', '-53.00'],
				['2034-10-28', '-101.00'],
			].map(([date, amount]) =>
				bookedRow(date, amount, {
					counterpartyName: 'Example Leisure Venue',
					description: 'Example Leisure Venue',
					category: 'ENTERTAINMENT',
					transactionType: 'CARD_PAYMENT',
				}),
			),
		);
		const snapshot = await fixtures.transactions.find({
			where: {id: In(venue.map(({id}) => id))},
			order: {id: 'ASC'},
		});
		expect((await list(ownerAgent)).monthlyTotal).toBe(before.monthlyTotal);
		const bills = await fixtures.createTransactions(ownerBankAccount, [
			...weeklyDates.map((date) =>
				bookedRow(date, '-8.00', {
					counterpartyName: 'Example Weekly Lessons',
					description: 'Example Weekly Lessons',
					category: 'EDUCATION',
				}),
			),
			...weeklyDates.map((date) =>
				bookedRow(date, '36.00', {
					counterpartyName: 'Example Weekly Employer',
					description: 'Example Weekly Employer',
					category: 'INCOME',
				}),
			),
			...['2026-07-19', '2026-08-16', '2026-09-13', '2026-10-11'].map((date) =>
				bookedRow(date, '-24.00', {
					counterpartyName: 'Example Four-Week Membership',
					description: 'Example Four-Week Membership',
					category: 'HEALTH',
				}),
			),
			...['2026-04-05', '2026-07-05', '2026-10-05'].map((date, index) =>
				bookedRow(date, ['-90.00', '-150.00', '-120.00'][index], {
					counterpartyName: 'Example Quarterly Bill',
					description: 'Example Quarterly Bill',
					category: 'SERVICES',
				}),
			),
			...MONTHS.map((month, index) =>
				bookedRow(`${month}-07`, '-20.00', {
					counterpartyName: 'Example Mixed Purpose',
					description: 'Example Mixed Purpose',
					category: index === 0 ? 'SHOPPING' : 'SERVICES',
				}),
			),
		]);
		const result = await list(ownerAgent);
		const names = result.series.map(({name}) => name);
		expect(names).not.toContain('Example Leisure Venue');
		expect(byName(result.series, 'Example Four-Week Membership')).toEqual([
			expect.objectContaining({
				cadence: 'FOUR_WEEKLY',
				amountKind: 'FIXED',
				typicalAmount: '24.00',
				monthlyEquivalent: '26.00',
				transactionCount: 4,
				nextExpectedDate: '2026-11-08',
				status: 'ACTIVE',
			}),
		]);
		expect(byName(result.series, 'Example Quarterly Bill')).toEqual([
			expect.objectContaining({cadence: 'QUARTERLY', amountKind: 'VARIABLE', monthlyEquivalent: '40.00'}),
		]);
		expect(names).not.toContain('Example Ordinary Grocery');
		expect(names).not.toContain('Example Ordinary Shop');
		expect(names).toEqual(
			expect.arrayContaining(['Example Weekly Lessons', 'Example Quarterly Bill', 'Example Mixed Purpose']),
		);
		expect((await list(ownerAgent, 'INCOME')).series).toEqual(
			expect.arrayContaining([expect.objectContaining({name: 'Example Weekly Employer', cadence: 'WEEKLY'})]),
		);
		const hiddenKey = seriesKey(retail[0].merchantKey!, 'EUR', retail[0].id);
		await hide(ownerAgent, hiddenKey).expect(404, refusal(404, 'recurring_not_found'));
		await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: hiddenKey}})
			.expect(404);
		const venueKey = seriesKey(venue[0].merchantKey!, 'EUR', venue[0].id);
		await hide(ownerAgent, venueKey).expect(404);
		await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: venueKey}})
			.expect(404);
		expect(
			await fixtures.transactions.find({where: {id: In(venue.map(({id}) => id))}, order: {id: 'ASC'}}),
		).toEqual(snapshot);
		await fixtures.transactions.delete([...retail, ...bills, ...venue].map(({id}) => id));
	});

	it('lists recurring payments with cadence, amounts and flags', async () => {
		const {series, baseCurrency} = await list(ownerAgent);

		expect(baseCurrency).toBe('EUR');
		expect(byName(series, 'Example Gym')).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					cadence: 'MONTHLY',
					amountKind: 'FIXED',
					currency: 'EUR',
					typicalAmount: '29.99',
					monthlyEquivalent: '29.99',
					transactionCount: 6,
					nextExpectedDate: '2026-11-03',
					status: 'ACTIVE',
					flags: [],
					priceChange: null,
					hidden: false,
					category: 'HEALTH',
					merchantLogoUrl: null,
				}),
				expect.objectContaining({currency: 'GBP', typicalAmount: '29.99', monthlyEquivalent: '34.50'}),
			]),
		);
		expect(byName(series, 'Example Streaming')).toEqual([
			expect.objectContaining({
				typicalAmount: '11.50',
				monthlyEquivalent: '11.50',
				flags: [],
				priceChange: {amount: '1.50', since: '2026-10-08'},
			}),
		]);
		expect(byName(series, 'Example Phone')).toEqual([
			expect.objectContaining({status: 'ACTIVE', flags: ['LATE'], nextExpectedDate: '2026-10-14'}),
		]);
		expect(byName(series, 'Example Magazine')).toEqual([expect.objectContaining({status: 'ENDED'})]);
		expect(byName(series, 'Example Insurer')).toEqual([
			expect.objectContaining({
				cadence: 'YEARLY',
				monthlyEquivalent: '10.00',
				hidden: false,
				category: 'INSURANCE',
			}),
		]);
	});

	it('suggests an annual series from two payments of one amount, except for ordinary purchases', async () => {
		const variants = [
			['Example Annual Grocery', 'GROCERIES', 2, false],
			['Example Annual Dinner', 'EATING_OUT', 2, false],
			['Example Annual Unknown', null, 2, true],
			['Example Annual Membership', 'HEALTH', 2, true],
			['Example Annual Cover', 'INSURANCE', 3, true],
		] as const;
		for (const [name, category, count] of variants) {
			await fixtures.createTransactions(
				ownerBankAccount,
				Array.from({length: count}, (_, index) =>
					bookedRow(`${2024 + index}-02-18`, '-84.00', {counterpartyName: name, description: name, category}),
				),
			);
		}
		const {series} = await list(ownerAgent);
		for (const [name, , count, suggested] of variants) {
			const entries = byName(series, name);
			if (suggested)
				expect(entries).toEqual([expect.objectContaining({cadence: 'YEARLY', transactionCount: count})]);
			else expect(entries).toEqual([]);
		}
	});

	it('finds rent across a settled status and a change in how the bank names the payee', async () => {
		const ds = app.get(DataSource);
		const runner = ds.createQueryRunner();
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		const rentRows = await fixtures.transactions.findBy({bankAccountId: ownerBankAccount.id, amount: '-650.00'});
		const ids = rentRows.map(({id}) => id);
		try {
			for (const row of rentRows) {
				await runner.query('UPDATE bank_transactions SET "merchantKey" = $1 WHERE id = $2', [
					row.counterpartyName ? 'EXPENSE:alex-sam exämple' : 'EXPENSE:transfer to alex-sam example',
					row.id,
				]);
			}
			const before = await list(ownerAgent);
			const legacy = before.series.find(({typicalAmount}) => typicalAmount === '650.00')!;
			await hide(ownerAgent, legacy.key).expect(204);
			const saved = await hides.findBy({accountId: owner.id, seriesKey: legacy.key});
			const source = await runner.query(
				"SELECT to_jsonb(t) - 'merchantKey' AS state FROM bank_transactions t WHERE id = ANY($1::uuid[]) ORDER BY id",
				[ids],
			);
			const migration = ds.migrations.find(
				(entry) => entry.name === 'RefreshBankTransactionMerchantKeysForTransferPayees20261023230000',
			)!;
			await migration.up(runner);
			const result = await list(ownerAgent);
			const rent = result.series.filter(({typicalAmount}) => typicalAmount === '650.00');

			expect(rent).toEqual([
				expect.objectContaining({
					cadence: 'MONTHLY',
					transactionCount: 5,
					nextExpectedDate: '2026-10-27',
					status: 'ACTIVE',
					hidden: true,
				}),
			]);
			expect(rent[0].key).not.toBe(legacy.key);
			expect(result.monthlyTotal).toBe(before.monthlyTotal);
			expect(await hides.findBy({accountId: owner.id, seriesKey: legacy.key})).toEqual(saved);
			expect(
				await runner.query(
					"SELECT to_jsonb(t) - 'merchantKey' AS state FROM bank_transactions t WHERE id = ANY($1::uuid[]) ORDER BY id",
					[ids],
				),
			).toEqual(source);
			const drill = await ownerAgent
				.get('/bank-transactions')
				.query({filter: {recurringSeriesKey: rent[0].key}})
				.expect(200);
			expect(drill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual([...ids].sort());
			await hide(ownerAgent, rent[0].key, false).expect(204);
			expect(parseCents((await list(ownerAgent)).monthlyTotal) - parseCents(before.monthlyTotal)).toBe(65000n);
		} finally {
			await runner.release();
		}
	});

	it('leaves out irregular, internal, refunded and pending payments, income and other owners', async () => {
		const names = (await list(ownerAgent)).series.map(({name}) => name);

		for (const excluded of [
			'Example Shop',
			'Example Savings',
			'Example Exchange',
			'Example Refunder',
			'Example Pending',
			'Example Employer',
			'Example Club',
		]) {
			expect(names).not.toContain(excluded);
		}
		expect((await list(otherAgent)).series.map(({name}) => name)).toEqual(['Example Club']);
		const excluded = await fixtures.transactions.findBy({
			bankAccountId: ownerBankAccount.id,
			counterpartyName: In([
				'Example Shop',
				'Example Savings',
				'Example Exchange',
				'Example Refunder',
				'Example Pending',
			]),
		});
		for (const row of excluded) expect(await recurring(ownerAgent, row.id)).toBeNull();
		const [owned] = await fixtures.transactions.findBy({bankAccountId: ownerBankAccount.id});
		await otherAgent
			.get(`/bank-transactions/${owned.id}/recurring`)
			.query({asOf: AS_OF})
			.expect(404, refusal(404, 'transaction_not_found'));
		await ownerAgent
			.get(`/bank-transactions/${randomUUID()}/recurring`)
			.query({asOf: AS_OF})
			.expect(404, refusal(404, 'transaction_not_found'));
	});

	it.each(['', '2026-02-30', 'invalid'])('rejects an invalid recurring lookup date %p', async (asOf) => {
		await ownerAgent.get(`/bank-transactions/${randomUUID()}/recurring`).query({asOf}).expect(400);
	});

	it('lists recurring income apart from bills in the same read, and each payment’s detail lists the series’ newest payments through the given day', async () => {
		const {expenses, income} = await lists(ownerAgent);
		expect(income.series).toEqual([
			expect.objectContaining({name: 'Example Employer', cadence: 'MONTHLY', typicalAmount: '2500.00'}),
		]);
		expect(expenses.series.every(({name}) => name !== 'Example Employer')).toBe(true);
		const rows = await fixtures.transactions.find({
			where: {bankAccountId: ownerBankAccount.id, counterpartyName: 'Example Employer'},
			order: {bookingDate: 'DESC'},
		});
		const counted = rows.filter(({bookingDate}) => bookingDate! <= AS_OF);
		expect(counted.length).toBeLessThan(rows.length);
		expect((await recurring(ownerAgent, rows.at(-1)!.id))?.payments).toEqual(await payments(counted.slice(0, 3)));
		expect((await recurring(ownerAgent, rows[0].id))?.payments).toEqual(await payments(counted.slice(0, 3)));
	});

	it('drills through to exactly the series payments', async () => {
		const gym = (await list(ownerAgent)).series.find(
			(entry) => entry.name === 'Example Gym' && entry.currency === 'EUR',
		)!;

		const response = await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: gym.key}, pagination: {pageIndex: 0, pageSize: 50}})
			.expect(200);

		expect(response.body.total).toBe(gym.transactionCount);
		expect(
			response.body.transactions.every(
				(row: {counterpartyName: string; currency: string}) =>
					row.counterpartyName === 'Example Gym' && row.currency === 'EUR',
			),
		).toBe(true);
	});
});
