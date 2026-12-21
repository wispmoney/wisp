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

describe('RecurringSeries', () => {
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
			...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}),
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

	it('links a renamed payee from bank evidence for each owner separately, keeping source rows unchanged', async () => {
		const oldName = 'Example Renamed Legacy';
		const currentName = 'Example Renamed Current';
		const seed = async (bankAccount: BankAccount) =>
			fixtures.createTransactions(
				bankAccount,
				MONTHS.map((month, index) =>
					bookedRow(`${month}-03`, index < 3 ? '-40.00' : '-68.00', {
						counterpartyName: index < 3 ? oldName : currentName,
						description: sepaNaming(currentName),
						category: 'INSURANCE',
					}),
				),
			);
		const rows = await seed(ownerBankAccount);
		const otherRows = await seed(await fixtures.createBankAccount(await fixtures.createConnection(otherOwner)));
		const ids = rows.map(({id}) => id);
		const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
		const selected = (series: SeriesBody[]) => series.filter(({name}) => [oldName, currentName].includes(name));
		const beforeTotal = (await list(ownerAgent)).monthlyTotal;
		const result = selected((await list(ownerAgent)).series);
		expect(result).toEqual([
			expect.objectContaining({name: currentName, transactionCount: 6, monthlyEquivalent: '68.00'}),
		]);
		const otherResult = selected((await list(otherAgent)).series);
		expect(otherResult).toEqual([expect.objectContaining({name: currentName, transactionCount: 6})]);
		expect(otherResult[0].key).not.toBe(result[0].key);
		const drill = await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: result[0].key}, pagination: {pageIndex: 0, pageSize: 50}})
			.expect(200);
		expect(drill.body.total).toBe(ids.length);
		expect(drill.body.transactions.map((row: {id: string}) => row.id).sort()).toEqual([...ids].sort());
		await hide(ownerAgent, result[0].key).expect(204);
		const afterTotal = (await list(ownerAgent)).monthlyTotal;
		expect(parseCents(afterTotal) - parseCents(beforeTotal)).toBe(-6800n);
		expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
		await hide(ownerAgent, result[0].key, false).expect(204);
		expect((await list(ownerAgent)).monthlyTotal).toBe(beforeTotal);
		await fixtures.transactions.delete([...ids, ...otherRows.map(({id}) => id)]);
	});

	it.each([
		[
			'interleaved names',
			3,
			0,
			true,
			['50.00', '25.00', '100.00', '75.00', '40.00', '60.00'],
			'55.00',
			'2027-01-10',
		],
		['long same-account history', 2, 24, true, ['50.00', '25.00', '100.00', '75.00'], '62.50', '2026-11-10'],
		['long moved-account history', 2, 24, false, ['50.00', '25.00', '100.00', '75.00'], '62.50', '2026-11-10'],
	] as const)(
		'current naming period: preserves cost, hiding and exact membership for %s',
		async (label, nameCount, oldCount, sameAccount, amounts, cost, due) => {
			const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
			const connection = await fixtures.createConnection(owner);
			const bank = await fixtures.createBankAccount(connection);
			const oldBank = sameAccount ? bank : await fixtures.createBankAccount(connection);
			const name = `Example Complete Period ${label}`;
			let asOf: string = due;
			const read = async () =>
				(await ownerAgent.get('/recurring-series').query({asOf}).expect(200)).body.expenses as Awaited<
					ReturnType<typeof list>
				>;
			const keys: string[] = [];
			try {
				const current = await fixtures.createTransactions(
					bank,
					amounts.map((amount, index) =>
						bookedRow(`2026-${String(index + 7).padStart(2, '0')}-10`, `-${amount}`, {
							counterpartyName: `${name} Variant ${index % nameCount}`,
							description: sepaNaming(name),
						}),
					),
				);
				const before = await read();
				const baseline = before.series.find(
					({name: entryName}) => entryName === current.at(-1)!.displayDescription,
				)!;
				expect(baseline).toMatchObject({
					amountKind: 'VARIABLE',
					typicalAmount: cost,
					monthlyEquivalent: cost,
					transactionCount: current.length,
					nextExpectedDate: due,
					status: 'ACTIVE',
				});
				keys.push(baseline.key);
				const previous = await fixtures.createTransactions(
					oldBank,
					Array.from({length: oldCount}, (_, index) =>
						bookedRow(new Date(Date.UTC(2024, index + 6, 3)).toISOString().slice(0, 10), '-16.00', {
							counterpartyName: `${name} Historical`,
							description: sepaNaming(name),
						}),
					),
				);
				const ids = [...previous, ...current].map(({id}) => id);
				const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
				const saved = await hides.find({
					where: {accountId: owner.id, seriesKey: In(keys)},
					order: {id: 'ASC'},
				});
				for (let attempt = 0; attempt < 2; attempt++) {
					const result = await read();
					const linked = result.series.filter(({name: entryName}) => entryName.startsWith(name));
					expect(linked).toEqual([
						expect.objectContaining({
							amountKind: 'VARIABLE',
							typicalAmount: cost,
							monthlyEquivalent: cost,
							transactionCount: ids.length,
							nextExpectedDate: due,
							status: 'ACTIVE',
							hidden: false,
						}),
					]);
					keys.push(linked[0].key);
					expect(result.monthlyTotal).toBe(before.monthlyTotal);
					const drill = await ownerAgent
						.get('/bank-transactions')
						.query({
							filter: {recurringSeriesKey: linked[0].key},
							pagination: {pageIndex: 0, pageSize: 50},
						})
						.expect(200);
					expect(drill.body.total).toBe(ids.length);
					expect(drill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual([...ids].sort());
					expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(
						snapshot,
					);
					expect(
						await hides.find({where: {accountId: owner.id, seriesKey: In(keys)}, order: {id: 'ASC'}}),
					).toEqual(saved);
				}
				const linkedKey = keys.at(-1)!;
				const returnedName =
					previous.length && sameAccount ? previous[0].counterpartyName : current[0].counterpartyName;
				const returned = await fixtures.createTransaction(
					bank,
					bookedRow(due, '-50.00', {counterpartyName: returnedName, description: sepaNaming(name)}),
				);
				ids.push(returned.id);
				const usual = nameCount === 3 ? '55.00' : '50.00';
				const continued = await read();
				const continuedDue = new Date(Date.UTC(Number(due.slice(0, 4)), Number(due.slice(5, 7)), 10))
					.toISOString()
					.slice(0, 10);
				expect(continued.series.filter(({key}) => key === linkedKey)).toEqual([
					expect.objectContaining({
						amountKind: 'VARIABLE',
						typicalAmount: usual,
						monthlyEquivalent: '50.00',
						transactionCount: ids.length,
						nextExpectedDate: continuedDue,
						status: 'ACTIVE',
						hidden: false,
					}),
				]);
				expect(parseCents(continued.monthlyTotal) - parseCents(before.monthlyTotal)).toBe(
					5000n - parseCents(cost),
				);
				const continuedDrill = await ownerAgent
					.get('/bank-transactions')
					.query({
						filter: {recurringSeriesKey: linkedKey},
						pagination: {pageIndex: 0, pageSize: 50},
					})
					.expect(200);
				expect(continuedDrill.body.total).toBe(ids.length);
				expect(continuedDrill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
					[...ids].sort(),
				);
				expect(
					await hides.find({where: {accountId: owner.id, seriesKey: In(keys)}, order: {id: 'ASC'}}),
				).toEqual(saved);
				expect(
					await fixtures.transactions.find({
						where: {id: In(ids.filter((id) => id !== returned.id))},
						order: {id: 'ASC'},
					}),
				).toEqual(snapshot);
				const continuedSnapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
				asOf = continuedDue;
				const shownTotal = (await read()).monthlyTotal;
				asOf = due;
				await hide(ownerAgent, linkedKey).expect(204);
				expect((await read()).series.find(({key}) => key === linkedKey)?.hidden).toBe(true);
				const dismissed = await hides.findBy({accountId: owner.id, seriesKey: linkedKey});
				expect(dismissed).toEqual([expect.objectContaining({transactionIds: ids})]);
				asOf = continuedDue;
				const next = await fixtures.createTransaction(
					bank,
					bookedRow(continuedDue, '-50.00', {
						counterpartyName: returnedName,
						description: sepaNaming(name),
					}),
				);
				const after = await read();
				expect(after.series.filter(({key}) => key === linkedKey)).toEqual([
					expect.objectContaining({
						transactionCount: ids.length + 1,
						status: 'ACTIVE',
						hidden: true,
					}),
				]);
				expect(parseCents(after.monthlyTotal) - parseCents(shownTotal)).toBe(-parseCents(usual));
				const drill = await ownerAgent
					.get('/bank-transactions')
					.query({
						filter: {recurringSeriesKey: linkedKey},
						pagination: {pageIndex: 0, pageSize: 50},
					})
					.expect(200);
				expect(drill.body.total).toBe(ids.length + 1);
				expect(drill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
					[...ids, next.id].sort(),
				);
				expect(await hides.findBy({accountId: owner.id, seriesKey: linkedKey})).toEqual(dismissed);
				expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(
					continuedSnapshot,
				);
				const expected = after.series.find(({key}) => key === linkedKey)!.nextExpectedDate;
				asOf = new Date(Date.parse(`${expected}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
				const late = await fixtures.createTransaction(
					bank,
					bookedRow(asOf, '-50.00', {
						counterpartyName: returnedName,
						description: sepaNaming(name),
					}),
				);
				expect((await read()).series.filter(({key}) => key === linkedKey)).toEqual([
					expect.objectContaining({hidden: false, status: 'ACTIVE', transactionCount: ids.length + 2}),
				]);
				const restartedDrill = await ownerAgent
					.get('/bank-transactions')
					.query({
						filter: {recurringSeriesKey: linkedKey},
						pagination: {pageIndex: 0, pageSize: 50},
					})
					.expect(200);
				expect(restartedDrill.body.total).toBe(ids.length + 2);
				expect(restartedDrill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
					[...ids, next.id, late.id].sort(),
				);
				expect(await hides.findBy({accountId: owner.id, seriesKey: linkedKey})).toEqual(dismissed);
				expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(
					continuedSnapshot,
				);
			} finally {
				if (keys.length) await hides.delete({accountId: owner.id, seriesKey: In(keys)});
				await fixtures.connections.delete(connection.id);
			}
		},
	);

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

	it('retail suggestions: keeps a retail series hidden earlier listed as hidden until shown again', async () => {
		const name = 'Example Hidden Retail';
		const rows = await fixtures.createTransactions(
			ownerBankAccount,
			MONTHS.map((month, index) =>
				bookedRow(`${month}-09`, index < 3 ? '-12.00' : '-24.00', {
					counterpartyName: name,
					description: name,
					category: 'GROCERIES',
				}),
			),
		);
		const ids = rows.map(({id}) => id);
		const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
		const totalBefore = (await list(ownerAgent)).monthlyTotal;
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		await hides.insert({
			accountId: owner.id,
			seriesKey: seriesKey(rows[0].merchantKey!, 'EUR', rows[0].id),
			transactionIds: ids,
		});
		const result = await list(ownerAgent);
		const chosen = byName(result.series, name);
		expect(chosen).toEqual([expect.objectContaining({transactionCount: 6, hidden: true})]);
		expect(parseCents(result.monthlyTotal) - parseCents(totalBefore)).toBe(0n);
		await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: chosen[0].key}})
			.expect(200);
		await hide(ownerAgent, chosen[0].key, false).expect(204);
		expect(byName((await list(ownerAgent)).series, name)).toEqual([]);
		expect(
			await hides.countBy({
				accountId: owner.id,
				seriesKey: In([0, 3].map((offset) => seriesKey(rows[offset].merchantKey!, 'EUR', rows[offset].id))),
			}),
		).toBe(0);
		expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
		await fixtures.transactions.delete(ids);
	});

	it.each([[true], [false]] as const)(
		'regrouped hides: hides parts hidden %s as one series across names and bank accounts',
		async (bothHidden) => {
			const hidden = true;
			const label = bothHidden ? 'Both' : 'First';
			const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
			const oldName = `Example Linked Old ${label}`;
			const newName = `Example Linked New ${label}`;
			const otherBank = await fixtures.createBankAccount(await fixtures.createConnection(owner));
			const rows = [
				...(await fixtures.createTransactions(
					ownerBankAccount,
					monthly('07', '-24.00', oldName, {description: sepaNaming(newName)}).slice(0, 3),
				)),
				...(await fixtures.createTransactions(otherBank, monthly('07', '-48.00', newName).slice(3))),
			];
			const ids = rows.map(({id}) => id);
			const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
			const legacyKeys = [0, 3].map((offset) => seriesKey(rows[offset].merchantKey!, 'EUR', rows[offset].id));
			const totalBefore = (await list(ownerAgent)).monthlyTotal;
			await hides.insert(
				(bothHidden ? [0, 3] : [0]).map((offset, index) => ({
					accountId: owner.id,
					seriesKey: legacyKeys[index],
					transactionIds: ids.slice(offset, offset + 3),
				})),
			);
			const result = await list(ownerAgent);
			const merged = byName(result.series, newName);
			expect(merged).toEqual([
				expect.objectContaining({transactionCount: 6, monthlyEquivalent: '48.00', hidden}),
			]);
			expect(parseCents(result.monthlyTotal) - parseCents(totalBefore)).toBe(hidden ? -4800n : 0n);
			const drill = await ownerAgent
				.get('/bank-transactions')
				.query({
					filter: {recurringSeriesKey: merged[0].key},
					pagination: {pageIndex: 0, pageSize: 50},
				})
				.expect(200);
			expect(drill.body.transactions.map((row: {id: string}) => row.id).sort()).toEqual([...ids].sort());
			await hide(ownerAgent, merged[0].key, false).expect(204);
			expect(byName((await list(ownerAgent)).series, newName)[0].hidden).toBe(false);
			expect(await hides.countBy({accountId: owner.id, seriesKey: In(legacyKeys)})).toBe(0);
			expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
			await fixtures.transactions.delete(ids);
		},
	);

	it.each([
		[
			'cross-account variable bills',
			['-50.00', '-25.00', '-100.00', '-75.00'],
			false,
			false,
			'VARIABLE',
			'62.50',
			6250n,
		],
		[
			'cross-account alternating names',
			['-17.00', '-17.00', '-17.00', '-17.00'],
			true,
			false,
			'FIXED',
			'17.00',
			1700n,
		],
		[
			'same-account variable alternating names',
			['-50.00', '-25.00', '-100.00', '-75.00'],
			true,
			true,
			'VARIABLE',
			'62.50',
			6250n,
		],
		[
			'same-account fixed alternating names',
			['-17.00', '-17.00', '-17.00', '-17.00'],
			true,
			true,
			'FIXED',
			'17.00',
			1700n,
		],
	] as const)(
		'current-stream continuation: retains %s through linking, grace and drill-through',
		async (label, amounts, alternateNames, sameAccount, amountKind, typicalAmount, cost) => {
			const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
			const name = `Example Current Stream ${label}`;
			const oldName = `Example Previous Stream ${label}`;
			const connection = await fixtures.createConnection(owner);
			const currentBank = await fixtures.createBankAccount(connection);
			const readAt = async (asOf: string) =>
				(await ownerAgent.get('/recurring-series').query({asOf}).expect(200)).body.expenses as Awaited<
					ReturnType<typeof list>
				>;
			const dates = ['2026-11-10', '2026-11-11', '2026-11-15', '2026-11-16'];
			const totalsWithout = await Promise.all(dates.map(async (date) => (await readAt(date)).monthlyTotal));
			const current = await fixtures.createTransactions(
				currentBank,
				['2026-07', '2026-08', '2026-09', '2026-10'].map((month, index) =>
					bookedRow(`${month}-10`, amounts[index], {
						counterpartyName: alternateNames && index % 2 === 0 ? `${name} Alternate` : name,
						description: sepaNaming(name),
					}),
				),
			);
			const ids = current.map(({id}) => id);
			const legacyKeys: string[] = [];
			try {
				const [baseline] = byName((await readAt('2026-11-10')).series, name);
				expect(baseline).toMatchObject({
					amountKind,
					typicalAmount,
					monthlyEquivalent: typicalAmount,
					transactionCount: 4,
					nextExpectedDate: '2026-11-10',
					status: 'ACTIVE',
				});
				const drill = async (key: string, expectedIds: string[]) => {
					const response = await ownerAgent
						.get('/bank-transactions')
						.query({filter: {recurringSeriesKey: key}, pagination: {pageIndex: 0, pageSize: 50}})
						.expect(200);
					expect(response.body.total).toBe(expectedIds.length);
					expect(response.body.transactions.map((row: {id: string}) => row.id).sort()).toEqual(
						[...expectedIds].sort(),
					);
				};
				await drill(baseline.key, ids);
				const previous = await fixtures.createTransactions(
					sameAccount ? currentBank : ownerBankAccount,
					['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map((month) =>
						bookedRow(`${month}-03`, '-16.00', {counterpartyName: oldName, description: sepaNaming(name)}),
					),
				);
				ids.push(...previous.map(({id}) => id));
				const snapshot = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
				let linkedKey: string | undefined;
				for (const [index, date] of dates.entries()) {
					const result = await readAt(date);
					const linked = byName(result.series, name);
					const ended = date === '2026-11-16';
					expect(linked).toEqual([
						expect.objectContaining({
							amountKind: baseline.amountKind,
							typicalAmount: baseline.typicalAmount,
							monthlyEquivalent: baseline.monthlyEquivalent,
							transactionCount: ids.length,
							firstDate: '2026-01-03',
							lastDate: '2026-10-10',
							nextExpectedDate: baseline.nextExpectedDate,
							status: ended ? 'ENDED' : 'ACTIVE',
							hidden: false,
						}),
					]);
					linkedKey ??= linked[0].key;
					expect(linked[0].key).toBe(linkedKey);
					expect(linked[0].flags.includes('LATE')).toBe(!ended && date > '2026-11-10');
					if (ended) expect(linked[0].flags).toEqual([]);
					expect(parseCents(result.monthlyTotal) - parseCents(totalsWithout[index])).toBe(ended ? 0n : cost);
					await drill(linked[0].key, ids);
				}
				expect(await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}})).toEqual(snapshot);
				legacyKeys.push(linkedKey!);
				await hide(ownerAgent, linkedKey!).expect(204);
				const dismissed = await hides.findBy({accountId: owner.id, seriesKey: linkedKey});
				expect(dismissed).toEqual([
					expect.objectContaining({
						transactionIds: [...previous, ...current].map(({id}) => id),
					}),
				]);
				const next = await fixtures.createTransaction(
					currentBank,
					bookedRow('2026-11-10', amounts[0], {
						counterpartyName: sameAccount ? previous[0].counterpartyName : current[0].counterpartyName,
						description: sepaNaming(name),
					}),
				);
				ids.push(next.id);
				const after = await readAt('2026-11-11');
				expect(after.series.filter(({key}) => key === linkedKey)).toEqual([
					expect.objectContaining({
						key: linkedKey,
						hidden: true,
						amountKind,
						typicalAmount: amountKind === 'VARIABLE' ? '50.00' : '17.00',
						monthlyEquivalent: amountKind === 'VARIABLE' ? '50.00' : '17.00',
						transactionCount: ids.length,
						nextExpectedDate: '2026-12-10',
						status: 'ACTIVE',
					}),
				]);
				expect(after.monthlyTotal).toBe(totalsWithout[1]);
				await drill(linkedKey!, ids);
				expect(await hides.findBy({accountId: owner.id, seriesKey: linkedKey})).toEqual(dismissed);
				expect(
					await fixtures.transactions.find({
						where: {id: In(ids.filter((id) => id !== next.id))},
						order: {id: 'ASC'},
					}),
				).toEqual(snapshot);
				const beforeRestart = await fixtures.transactions.find({where: {id: In(ids)}, order: {id: 'ASC'}});
				const late = await fixtures.createTransaction(
					currentBank,
					bookedRow('2026-12-16', amounts[0], {
						counterpartyName: sameAccount ? previous[0].counterpartyName : current[0].counterpartyName,
						description: sepaNaming(name),
					}),
				);
				ids.push(late.id);
				expect((await readAt('2026-12-16')).series.filter(({key}) => key === linkedKey)).toEqual([
					expect.objectContaining({
						hidden: false,
						amountKind,
						typicalAmount: amountKind === 'VARIABLE' ? '50.00' : '17.00',
						monthlyEquivalent: amountKind === 'VARIABLE' ? '50.00' : '17.00',
						transactionCount: ids.length,
						nextExpectedDate: '2027-01-10',
						status: 'ACTIVE',
					}),
				]);
				await drill(linkedKey!, ids);
				expect(await hides.findBy({accountId: owner.id, seriesKey: linkedKey})).toEqual(dismissed);
				expect(
					await fixtures.transactions.find({
						where: {id: In(ids.filter((id) => id !== late.id))},
						order: {id: 'ASC'},
					}),
				).toEqual(beforeRestart);
			} finally {
				if (legacyKeys.length) await hides.delete({accountId: owner.id, seriesKey: In(legacyKeys)});
				await fixtures.transactions.delete(ids);
				await fixtures.connections.delete(connection.id);
			}
		},
	);

	it('current-stream continuation: preserves a qualified raw-name anchor across recognized price parts', async () => {
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		const name = 'Example Reconciled Current Prices';
		const oldName = 'Example Reconciled Legacy Prices';
		const connection = await fixtures.createConnection(owner);
		const bank = await fixtures.createBankAccount(connection);
		const keys: string[] = [];
		const readAt = async (asOf = '2037-04-24') =>
			(await ownerAgent.get('/recurring-series').query({asOf}).expect(200)).body.expenses as Awaited<
				ReturnType<typeof list>
			>;
		const row = (date: string, amount: string, counterpartyName = name) =>
			bookedRow(date, amount, {counterpartyName, description: sepaNaming(name)});
		try {
			const current = await fixtures.createTransactions(bank, [
				...['2036-07', '2036-08', '2036-09', '2036-10', '2036-11'].map((month) => row(`${month}-24`, '-70.00')),
				...['2036-12-19', '2037-01-17', '2037-02-15', '2037-03-13'].map((date) => row(date, '-21.00')),
			]);
			const [baseline] = byName((await readAt()).series, name);
			expect(baseline).toMatchObject({
				amountKind: 'FIXED',
				typicalAmount: '21.00',
				monthlyEquivalent: '21.00',
				transactionCount: current.length,
				nextExpectedDate: '2037-04-24',
				status: 'ACTIVE',
			});
			const previous = await fixtures.createTransactions(
				bank,
				['2036-01', '2036-02', '2036-03', '2036-04', '2036-05', '2036-06'].map((month) =>
					row(`${month}-03`, '-20.00', oldName),
				),
			);
			const noise = await fixtures.createTransactions(
				bank,
				['2036-02-20', '2036-08-24'].map((date) => row(date, '-0.10')),
			);
			const ids = [...previous, ...current].map(({id}) => id);
			const allIds = [...ids, ...noise.map(({id}) => id)];
			const snapshot = await fixtures.transactions.find({where: {id: In(allIds)}, order: {id: 'ASC'}});
			const before = await readAt();
			const [linked] = byName(before.series, name);
			keys.push(linked.key);
			expect(byName(before.series, name)).toEqual([
				expect.objectContaining({
					amountKind: baseline.amountKind,
					typicalAmount: baseline.typicalAmount,
					monthlyEquivalent: baseline.monthlyEquivalent,
					nextExpectedDate: baseline.nextExpectedDate,
					status: baseline.status,
					transactionCount: ids.length,
				}),
			]);
			const drill = async (expectedIds: string[]) => {
				const response = await ownerAgent
					.get('/bank-transactions')
					.query({filter: {recurringSeriesKey: linked.key}, pagination: {pageIndex: 0, pageSize: 50}})
					.expect(200);
				expect(response.body.total).toBe(expectedIds.length);
				expect(response.body.transactions.map((entry: {id: string}) => entry.id).sort()).toEqual(
					[...expectedIds].sort(),
				);
			};
			await drill(ids);
			await hide(ownerAgent, linked.key).expect(204);
			const hidden = await readAt();
			expect(byName(hidden.series, name)[0].hidden).toBe(true);
			expect(parseCents(hidden.monthlyTotal) - parseCents(before.monthlyTotal)).toBe(-2100n);
			const saved = await hides.findBy({accountId: owner.id, seriesKey: linked.key});
			expect(saved).toEqual([expect.objectContaining({transactionIds: ids})]);
			const next = await fixtures.createTransaction(bank, row(baseline.nextExpectedDate, '-21.00'));
			const after = await readAt('2037-04-25');
			expect(byName(after.series, name)).toEqual([
				expect.objectContaining({
					key: linked.key,
					hidden: true,
					monthlyEquivalent: '21.00',
					nextExpectedDate: '2037-05-24',
					status: 'ACTIVE',
					transactionCount: ids.length + 1,
				}),
			]);
			expect(after.monthlyTotal).toBe(hidden.monthlyTotal);
			await drill([...ids, next.id]);
			expect(await hides.findBy({accountId: owner.id, seriesKey: linked.key})).toEqual(saved);
			expect(await fixtures.transactions.find({where: {id: In(allIds)}, order: {id: 'ASC'}})).toEqual(snapshot);
		} finally {
			if (keys.length) await hides.delete({accountId: owner.id, seriesKey: In(keys)});
			await fixtures.connections.delete(connection.id);
		}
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

			await fixtures.createTransactions(
				yearEnd.bankAccount,
				['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31'].map((date) =>
					bookedRow(date, '-35.00', {counterpartyName: 'Example Power', description: 'Example Power'}),
				),
			);
			const {expenses: february} = await lists(yearEnd.agent, '2027-02-01');
			expect(byName(february.series, 'Example Power')[0]).toMatchObject({
				thisMonth: {paid: [], due: [{date: '2027-02-28', amount: '35.00', late: false}]},
				nextMonth: {paid: [], due: [{date: '2027-03-31', amount: '35.00', late: false}]},
			});
			const {payments} = (
				await yearEnd.agent
					.get('/recurring-series/expected')
					.query({asOf: '2027-02-01', from: '2027-02-01', to: '2027-03-31'})
					.expect(200)
			).body as RecurringExpectedPayments;
			expect(payments.filter(({series}) => series.name === 'Example Power').map(({date}) => date)).toEqual([
				'2027-02-28',
				'2027-03-31',
			]);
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

	it('counts every series by default and hides one without touching its transactions', async () => {
		const before = await list(ownerAgent);
		const streaming = byName(before.series, 'Example Streaming')[0];
		expect(before.series.every(({hidden}) => !hidden)).toBe(true);
		expect(before.unconvertedCount).toBe(0);
		const gymRows = await fixtures.transactions.find({
			where: {bankAccountId: ownerBankAccount.id, counterpartyName: In(['Example Gym', 'Example Streaming'])},
			order: {id: 'ASC'},
		});
		const snapshot = gymRows.map(({id, category, categorySource, merchantKey, updatedAt}) => ({
			id,
			category,
			categorySource,
			merchantKey,
			updatedAt,
		}));

		await hide(ownerAgent, streaming.key).expect(204);

		const after = await list(ownerAgent);
		expect(after.series.at(-1)).toMatchObject({key: streaming.key, hidden: true});
		const streamingRow = gymRows.find(({counterpartyName}) => counterpartyName === 'Example Streaming')!;
		expect(await recurring(ownerAgent, streamingRow.id)).toBeNull();
		expect(parseCents(after.monthlyTotal) - parseCents(before.monthlyTotal)).toBe(-1150n);

		const rowsAfter = await fixtures.transactions.find({
			where: {id: In(snapshot.map(({id}) => id))},
			order: {id: 'ASC'},
		});
		expect(
			rowsAfter.map(({id, category, categorySource, merchantKey, updatedAt}) => ({
				id,
				category,
				categorySource,
				merchantKey,
				updatedAt,
			})),
		).toEqual(snapshot);
		await hide(ownerAgent, streaming.key, false).expect(204);
		expect((await list(ownerAgent)).monthlyTotal).toBe(before.monthlyTotal);
		expect(await recurring(ownerAgent, streamingRow.id)).toMatchObject({key: streaming.key, status: 'ACTIVE'});
	});

	it('keeps one hide when two hides of the same series arrive at once', async () => {
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		const streaming = byName((await list(ownerAgent)).series, 'Example Streaming')[0];
		try {
			for (let attempt = 0; attempt < 3; attempt++) {
				const responses = await Promise.all([hide(ownerAgent, streaming.key), hide(ownerAgent, streaming.key)]);
				expect(responses.map(({status}) => status)).toEqual([204, 204]);
				expect(await hides.countBy({accountId: owner.id, seriesKey: streaming.key})).toBe(1);
				await hide(ownerAgent, streaming.key, false).expect(204);
			}
		} finally {
			await hides.delete({accountId: owner.id, seriesKey: streaming.key});
		}
	});

	it('keeps a hidden series hidden when new payments arrive, until the owner shows it again', async () => {
		const streaming = byName((await list(ownerAgent)).series, 'Example Streaming')[0];
		await hide(ownerAgent, streaming.key).expect(204);

		await fixtures.createTransaction(
			ownerBankAccount,
			bookedRow('2026-10-16', '-11.50', {
				counterpartyName: 'Example Streaming',
				description: 'Example Streaming',
			}),
		);
		const [stillDismissed] = byName((await list(ownerAgent)).series, 'Example Streaming');
		expect(stillDismissed).toMatchObject({key: streaming.key, hidden: true, transactionCount: 7});

		await hide(ownerAgent, streaming.key, false).expect(204);
		expect(byName((await list(ownerAgent)).series, 'Example Streaming')[0].hidden).toBe(false);
	});

	it('keeps a series hidden when it is reclassified', async () => {
		const utility = {counterpartyName: 'Example Utility', description: 'Example Utility'};
		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-06-20', '-10.00', utility),
			bookedRow('2026-07-20', '-20.00', utility),
			bookedRow('2026-08-20', '-20.00', utility),
		]);
		const [variable] = byName((await list(ownerAgent)).series, 'Example Utility');
		expect(variable).toMatchObject({amountKind: 'VARIABLE', transactionCount: 3});
		await hide(ownerAgent, variable.key).expect(204);

		await fixtures.createTransaction(ownerBankAccount, bookedRow('2026-09-20', '-20.00', utility));
		const [fixed] = byName((await list(ownerAgent)).series, 'Example Utility');
		expect(fixed).toMatchObject({
			key: variable.key,
			amountKind: 'FIXED',
			hidden: true,
			transactionCount: 4,
			priceChange: {amount: '10.00', since: '2026-07-20'},
		});

		await hide(ownerAgent, fixed.key, false).expect(204);
		expect(byName((await list(ownerAgent)).series, 'Example Utility')[0].hidden).toBe(false);
	});

	it('keeps a split series hidden on one part only, so changing one leaves the other alone', async () => {
		const water = {counterpartyName: 'Example Water', description: 'Example Water'};
		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-05-21', '-20.00', water),
			bookedRow('2026-06-21', '-10.00', water),
			bookedRow('2026-07-21', '-20.00', water),
		]);
		const [variable] = byName((await list(ownerAgent)).series, 'Example Water');
		expect(variable).toMatchObject({amountKind: 'VARIABLE'});
		await hide(ownerAgent, variable.key).expect(204);

		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-08-21', '2026-09-21', '2026-10-16'].flatMap((date) => [
				bookedRow(date, '-10.00', water),
				bookedRow(date, '-20.00', water),
			]),
		);
		const parts = byName((await list(ownerAgent)).series, 'Example Water');
		expect(parts).toHaveLength(2);
		const hidden = parts.filter((part) => part.hidden);
		expect(hidden).toHaveLength(1);
		const other = parts.find(({key}) => key !== hidden[0].key)!;

		await hide(ownerAgent, other.key).expect(204);
		await hide(ownerAgent, other.key, false).expect(204);
		const after = byName((await list(ownerAgent)).series, 'Example Water');
		expect(after.find(({key}) => key === hidden[0].key)?.hidden).toBe(true);
		expect(after.find(({key}) => key === other.key)?.hidden).toBe(false);
	});

	it('shows a merged series again in full when it is shown again', async () => {
		const internet = {counterpartyName: 'Example Internet', description: 'Example Internet'};
		const initialRows = await fixtures.createTransactions(ownerBankAccount, [
			...['2026-01-22', '2026-02-22', '2026-03-22'].map((date) => bookedRow(date, '-10.00', internet)),
			...['2026-04-22', '2026-05-22', '2026-06-22'].map((date) => bookedRow(date, '-20.00', internet)),
		]);
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		await hides.insert(
			[0, 3].map((offset) => ({
				accountId: owner.id,
				seriesKey: seriesKey(initialRows[offset].merchantKey!, 'EUR', initialRows[offset].id),
				transactionIds: initialRows.slice(offset, offset + 3).map(({id}) => id),
			})),
		);

		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-07-22', '-30.00', internet),
			bookedRow('2026-08-22', '-40.00', internet),
			bookedRow('2026-09-22', '-50.00', internet),
		]);
		const [merged] = byName((await list(ownerAgent)).series, 'Example Internet');
		expect(merged).toMatchObject({amountKind: 'VARIABLE', transactionCount: 9, hidden: true});

		await hide(ownerAgent, merged.key, false).expect(204);
		expect(byName((await list(ownerAgent)).series, 'Example Internet')[0].hidden).toBe(false);
		expect(await hides.countBy({accountId: owner.id, transactionIds: ArrayContains([initialRows[0].id])})).toBe(0);
	});

	it('does not move a hide that was undone to the other part of a split', async () => {
		const supplier = {counterpartyName: 'Example Supplier', description: 'Example Supplier'};
		await fixtures.createTransactions(ownerBankAccount, [
			bookedRow('2026-05-17', '-30.00', supplier),
			bookedRow('2026-06-17', '-20.00', supplier),
			bookedRow('2026-07-17', '-20.00', supplier),
		]);
		const [variable] = byName((await list(ownerAgent)).series, 'Example Supplier');
		expect(variable.amountKind).toBe('VARIABLE');
		await hide(ownerAgent, variable.key).expect(204);

		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-08-17', '2026-09-17', '2026-10-17'].flatMap((date) => [
				bookedRow(date, '-10.00', supplier),
				bookedRow(date, '-20.00', supplier),
			]),
		);
		const parts = byName((await list(ownerAgent)).series, 'Example Supplier');
		expect(parts).toHaveLength(2);
		expect(parts.every(({key}) => key !== variable.key)).toBe(true);
		const hidden = parts.filter((part) => part.hidden);
		expect(hidden).toHaveLength(1);
		await hide(ownerAgent, hidden[0].key, false).expect(204);
		const reset = byName((await list(ownerAgent)).series, 'Example Supplier');
		expect(reset.map((part) => part.hidden)).toEqual([false, false]);
	});

	it('counts a hidden series again when its payments restart after stopping', async () => {
		const club = {counterpartyName: 'Example Club Membership', description: 'Example Club Membership'};
		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-04-05', '2026-05-05', '2026-06-05'].map((date) => bookedRow(date, '-19.00', club)),
		);
		const [stopped] = byName((await list(ownerAgent)).series, 'Example Club Membership');
		expect(stopped).toMatchObject({status: 'ENDED'});
		await hide(ownerAgent, stopped.key).expect(204);
		expect(byName((await list(ownerAgent)).series, 'Example Club Membership')[0].hidden).toBe(true);

		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-09-05', '2026-10-05'].map((date) => bookedRow(date, '-19.00', club)),
		);
		const [restarted] = byName((await list(ownerAgent)).series, 'Example Club Membership');
		expect(restarted).toMatchObject({key: stopped.key, status: 'ACTIVE', hidden: false});
		const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
		const stored = await hides.findBy({accountId: owner.id, seriesKey: stopped.key});
		expect(stored).toEqual([expect.objectContaining({transactionIds: expect.any(Array)})]);
		expect(stored[0].transactionIds).toHaveLength(3);
		await hide(ownerAgent, stopped.key).expect(204);
		expect(byName((await list(ownerAgent)).series, 'Example Club Membership')[0].hidden).toBe(true);
	});

	it('keeps a series hidden when backfilled history contains an older restart', async () => {
		const supplier = {counterpartyName: 'Example Historical Supplier', description: 'Example Historical Supplier'};
		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-08-05', '2026-09-05', '2026-10-05'].map((date) => bookedRow(date, '-20.00', supplier)),
		);
		const [fixed] = byName((await list(ownerAgent)).series, 'Example Historical Supplier');
		await hide(ownerAgent, fixed.key).expect(204);

		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-05-05', '2026-06-05', '2026-07-11'].map((date) => bookedRow(date, '-10.00', supplier)),
		);
		expect(byName((await list(ownerAgent)).series, 'Example Historical Supplier')).toEqual([
			expect.objectContaining({amountKind: 'FIXED', transactionCount: 6, hidden: true}),
		]);
	});

	it('adds a stopped series back to the total when its payments restart', async () => {
		const pool = {counterpartyName: 'Example Pool', description: 'Example Pool'};
		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-03-06', '2026-04-06', '2026-05-06'].map((date) => bookedRow(date, '-21.00', pool)),
		);
		const [stopped] = byName((await list(ownerAgent)).series, 'Example Pool');
		const totalBeforeRestart = Number((await list(ownerAgent)).monthlyTotal);
		await fixtures.createTransactions(
			ownerBankAccount,
			['2026-09-06', '2026-10-06'].map((date) => bookedRow(date, '-21.00', pool)),
		);

		const {series, monthlyTotal} = await list(ownerAgent);
		expect(byName(series, 'Example Pool')).toEqual([
			expect.objectContaining({key: stopped.key, status: 'ACTIVE', hidden: false}),
		]);
		expect(Number(monthlyTotal) - totalBeforeRestart).toBeCloseTo(21, 2);
	});

	it.each([[true], [false]] as const)(
		'keeps hiding when sequential prices become one history, both parts hidden %s',
		async (bothHidden) => {
			const hidden = true;
			const name = `Example Sequential ${bothHidden ? 'Both' : 'First'}`;
			const totalBefore = (await list(ownerAgent)).monthlyTotal;
			const rows = await fixtures.createTransactions(
				ownerBankAccount,
				MONTHS.map((month, index) =>
					bookedRow(`${month}-09`, index < 3 ? '-24.00' : '-48.00', {
						counterpartyName: name,
						description: name,
						category: 'SERVICES',
					}),
				),
			);
			const snapshot = await fixtures.transactions.find({
				where: {id: In(rows.map(({id}) => id))},
				order: {id: 'ASC'},
			});
			const hides: Repository<RecurringSeriesHide> = app.get(getRepositoryToken(RecurringSeriesHide));
			await hides.insert(
				(bothHidden ? [0, 3] : [0]).map((offset) => ({
					accountId: owner.id,
					seriesKey: seriesKey(rows[offset].merchantKey!, 'EUR', rows[offset].id),
					transactionIds: rows.slice(offset, offset + 3).map(({id}) => id),
				})),
			);
			const result = await list(ownerAgent);
			expect(byName(result.series, name)).toEqual([
				expect.objectContaining({
					amountKind: 'FIXED',
					transactionCount: 6,
					monthlyEquivalent: '48.00',
					hidden,
				}),
			]);
			expect(parseCents(result.monthlyTotal) - parseCents(totalBefore)).toBe(hidden ? 0n : 4800n);
			const [merged] = byName(result.series, name);
			await hide(ownerAgent, merged.key, false).expect(204);
			expect(byName((await list(ownerAgent)).series, name)[0].hidden).toBe(false);
			expect(
				await hides.countBy({
					accountId: owner.id,
					seriesKey: In([0, 3].map((offset) => seriesKey(rows[offset].merchantKey!, 'EUR', rows[offset].id))),
				}),
			).toBe(0);
			expect(
				await fixtures.transactions.find({where: {id: In(rows.map(({id}) => id))}, order: {id: 'ASC'}}),
			).toEqual(snapshot);
		},
	);

	it('keeps a series hidden through a price change without hiding a concurrent plan', async () => {
		const name = 'Example Parallel Memberships';
		const samePayee = {counterpartyName: name, description: name, category: 'SERVICES' as const};
		await fixtures.createTransactions(ownerBankAccount, [
			...MONTHS.slice(0, 3).map((month) => bookedRow(`${month}-07`, '-24.00', samePayee)),
			...MONTHS.map((month) => bookedRow(`${month}-15`, '-96.00', samePayee)),
		]);
		const old = byName((await list(ownerAgent)).series, name).find(
			({monthlyEquivalent}) => monthlyEquivalent === '24.00',
		)!;
		await hide(ownerAgent, old.key).expect(204);
		await fixtures.createTransactions(
			ownerBankAccount,
			MONTHS.slice(3).map((month) => bookedRow(`${month}-07`, '-48.00', samePayee)),
		);
		expect(byName((await list(ownerAgent)).series, name)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					key: old.key,
					amountKind: 'FIXED',
					monthlyEquivalent: '48.00',
					transactionCount: 6,
					hidden: true,
				}),
				expect.objectContaining({monthlyEquivalent: '96.00', transactionCount: 6, hidden: false}),
			]),
		);
		expect(byName((await list(ownerAgent)).series, name)).toHaveLength(2);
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

	it('rejects keys that are invalid, unknown or another owner’s', async () => {
		const [club] = (await list(otherAgent)).series;

		await hide(ownerAgent, club.key).expect(404);
		await hide(ownerAgent, club.key, false).expect(404);
		await hide(ownerAgent, '0'.repeat(32)).expect(404, refusal(404, 'recurring_not_found'));
		await hide(ownerAgent, 'not-a-key').expect(400);
		await otherAgent.patch(`/recurring-series/${club.key}/hidden`).send({hidden: 'MAYBE'}).expect(400);
		await otherAgent.patch(`/recurring-series/${club.key}/hidden`).send({}).expect(400);
		await ownerAgent.get('/recurring-series').expect(400);
		await ownerAgent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: club.key}})
			.expect(404);
	});

	it('reads and stores one coherent payment version while the ledger changes', async () => {
		const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const account = (await app.get(AccountService).findByEmail(fresh.credentials.email))!;
		const connection = await fixtures.createConnection(account);
		const bank = await fixtures.createBankAccount(connection);
		const rows = await fixtures.createTransactions(
			bank,
			monthly('12', '-40.00', 'Example Snapshot Race').slice(0, 3),
		);
		const read = SelectQueryBuilder.prototype.getRawMany;
		let concurrentPayment: BankTransaction | undefined;
		let armed = true;
		const query = jest.spyOn(SelectQueryBuilder.prototype, 'getRawMany').mockImplementation(async function (
			this: SelectQueryBuilder<BankTransaction>,
		) {
			const result = await read.call(this);
			if (
				armed &&
				this.getParameters().accountId === account.id &&
				this.getQuery().includes('bank_history_changes')
			) {
				armed = false;
				concurrentPayment = await fixtures.createTransaction(
					bank,
					bookedRow('2026-08-12', '-40.00', {
						counterpartyName: 'Example Snapshot Race',
					}),
				);
			}
			return result;
		});
		try {
			await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200);
			expect(concurrentPayment).toBeDefined();
			query.mockRestore();
			await fixtures.transactions.delete(concurrentPayment!.id);
			const response = await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200);
			const [series] = byName(response.body.expenses.series, 'Example Snapshot Race');
			expect(series.transactionCount).toBe(rows.length);
			const drill = await fresh.agent
				.get('/bank-transactions')
				.query({filter: {recurringSeriesKey: series.key}})
				.expect(200);
			expect(drill.body.total).toBe(series.transactionCount);
			expect(drill.body.transactions.map(({id}: {id: string}) => id).sort()).toEqual(
				rows.map(({id}) => id).sort(),
			);
		} finally {
			query.mockRestore();
			await fixtures.connections.delete(connection.id);
		}
	});

	it.each(['version', 'rows', 'commit', 'upsert'] as const)('retries after a failed snapshot %s', async (phase) => {
		const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const account = (await app.get(AccountService).findByEmail(fresh.credentials.email))!;
		const connection = await fixtures.createConnection(account);
		const bank = await fixtures.createBankAccount(connection);
		const rows = await fixtures.createTransactions(
			bank,
			monthly('12', '-40.00', 'Example Snapshot Retry').slice(0, 3),
		);
		const snapshots: Repository<RecurringSnapshot> = app.get(getRepositoryToken(RecurringSnapshot));
		const upsert = jest.spyOn(snapshots, 'upsert');
		if (phase === 'upsert') upsert.mockRejectedValueOnce(new Error('Synthetic snapshot write failure'));
		const read = SelectQueryBuilder.prototype.getRawMany;
		let armed = true;
		let restoreCommit: (() => void) | undefined;
		const query = jest.spyOn(SelectQueryBuilder.prototype, 'getRawMany').mockImplementation(async function (
			this: SelectQueryBuilder<BankTransaction>,
		) {
			const owner = this.getParameters().accountId === account.id;
			const version = this.getQuery().includes('bank_history_changes');
			if (armed && owner && ((phase === 'version' && version) || (phase === 'rows' && !version))) {
				armed = false;
				throw new Error('Synthetic snapshot read failure');
			}
			const result = await read.call(this);
			if (armed && owner && version && phase === 'commit') {
				armed = false;
				const commit = jest
					.spyOn(this.queryRunner!, 'commitTransaction')
					.mockRejectedValueOnce(new Error('Synthetic snapshot commit failure'));
				restoreCommit = () => commit.mockRestore();
			}
			return result;
		});
		try {
			await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(500);
			query.mockRestore();
			restoreCommit?.();
			upsert.mockRestore();
			const response = await fresh.agent.get('/recurring-series').query({asOf: AS_OF}).expect(200);
			expect(byName(response.body.expenses.series, 'Example Snapshot Retry')).toEqual([
				expect.objectContaining({transactionCount: rows.length, typicalAmount: '40.00'}),
			]);
		} finally {
			query.mockRestore();
			restoreCommit?.();
			upsert.mockRestore();
			await fixtures.connections.delete(connection.id);
		}
	});

	it('keeps stored detections across restarts and detects again when the detection rules change', async () => {
		const snapshots: Repository<RecurringSnapshot> = app.get(getRepositoryToken(RecurringSnapshot));
		const restarted = new RecurringSeriesService(
			app.get(getRepositoryToken(BankTransaction)),
			app.get(getRepositoryToken(RecurringSeriesHide)),
			app.get(getRepositoryToken(RecurringContinuationUnlink)),
			snapshots,
			app.get(MerchantLogoService),
			app.get(ReportScopeService),
		);
		const readRestarted = async () =>
			JSON.parse(
				JSON.stringify(
					await restarted.list(
						{
							id: owner.id,
							baseCurrency: 'EUR',
							baseCurrencyRevision: 0,
							baseAmountsRevision: 0,
							monthStartDay: 1,
						},
						AS_OF,
					),
				),
			) as unknown;
		const detect = jest.spyOn(detection, 'detectUndatedRecurringSeries');
		try {
			const before = await list(ownerAgent);
			const payload = (await snapshots.findOneByOrFail({accountId: owner.id})).payload as {
				series: Record<string, unknown>[];
				pairs: {joined: Record<string, unknown>}[];
			};
			expect(payload.series.length).toBeGreaterThan(0);
			for (const entry of [...payload.series, ...payload.pairs.map(({joined}) => joined)]) {
				expect(entry).not.toHaveProperty('monthlyEquivalent');
				expect(entry).not.toHaveProperty('status');
				expect(entry).not.toHaveProperty('flags');
			}
			detect.mockClear();
			expect(await readRestarted()).toEqual(await lists(ownerAgent));
			expect(detect).not.toHaveBeenCalled();

			await snapshots.update({accountId: owner.id}, {rulesVersion: 'older-rules'});
			expect(await list(ownerAgent)).toEqual(before);
			expect(detect).toHaveBeenCalledTimes(1);
			expect(await snapshots.findOneByOrFail({accountId: owner.id})).toMatchObject({
				rulesVersion: RECURRING_DETECTION_RULES_VERSION,
			});
		} finally {
			detect.mockRestore();
		}
	});

	it.each(['unchanged', 'changed'] as const)(
		'detects once when reads after a change overlap (%s inputs)',
		async (inputs) => {
			const extra = await fixtures.createTransactions(
				ownerBankAccount,
				monthly('17', '-9.00', 'Example Shared Bill', {category: 'SERVICES'}),
			);
			const server = app.getHttpServer();
			await app.listen(0, '127.0.0.1');
			let versionReads = 0;
			let allRead!: () => void;
			const snapshotsStarted = new Promise<void>((resolve) => (allRead = resolve));
			let releaseFollowers!: () => void;
			const leaderFinished = new Promise<void>((resolve) => (releaseFollowers = resolve));
			const read = SelectQueryBuilder.prototype.getRawMany;
			const query = jest.spyOn(SelectQueryBuilder.prototype, 'getRawMany').mockImplementation(async function (
				this: SelectQueryBuilder<BankTransaction>,
			) {
				const result = await read.call(this);
				if (this.getParameters().accountId === owner.id && this.getQuery().includes('bank_history_changes')) {
					const position = ++versionReads;
					if (position === 3) allRead();
					if (position <= 3) {
						await snapshotsStarted;
						if (position > 1) await leaderFinished;
					}
				}
				return result;
			});
			const detect = jest.spyOn(detection, 'detectUndatedRecurringSeries');
			const pending = [list(ownerAgent), lists(ownerAgent), list(ownerAgent)] as const;
			try {
				await Promise.race(pending);
				expect(detect).toHaveBeenCalledTimes(1);
				if (inputs === 'changed') {
					await fixtures.transactions.update(
						{id: In(extra.map(({id}) => id))},
						{displayDescription: 'Example Updated Bill'},
					);
				}
				const current = await list(ownerAgent);
				expect(
					byName(current.series, inputs === 'changed' ? 'Example Updated Bill' : 'Example Shared Bill'),
				).toHaveLength(1);
				const detections = inputs === 'changed' ? 2 : 1;
				expect(detect).toHaveBeenCalledTimes(detections);
				releaseFollowers();
				const reads = await Promise.all(pending);
				expect(byName(reads[0].series, 'Example Shared Bill')).toHaveLength(1);
				expect(reads[1].expenses).toEqual(reads[0]);
				expect(reads[2]).toEqual(reads[0]);
				expect(detect).toHaveBeenCalledTimes(detections);
				expect(await list(ownerAgent)).toEqual(current);
				expect(detect).toHaveBeenCalledTimes(detections);
			} finally {
				allRead();
				releaseFollowers();
				await Promise.allSettled(pending);
				query.mockRestore();
				detect.mockRestore();
				await new Promise<void>((resolve, reject) =>
					server.close((error?: Error) => (error ? reject(error) : resolve())),
				);
				await fixtures.transactions.delete(extra.map(({id}) => id));
			}
		},
	);

	it('detects once per change in the payments it reads, not on every read', async () => {
		const detect = jest.spyOn(detection, 'detectUndatedRecurringSeries');
		const dating = jest.spyOn(detection, 'atDate');
		try {
			const before = await list(ownerAgent);
			detect.mockClear();
			expect(await list(ownerAgent)).toEqual(before);
			expect(await list(ownerAgent, 'INCOME')).toEqual(expect.objectContaining({series: expect.any(Array)}));
			expect(detect).not.toHaveBeenCalled();

			const [gym] = byName(before.series, 'Example Gym');
			dating.mockClear();
			await hide(ownerAgent, gym.key).expect(204);
			expect(await app.get(RecurringSeriesService).findTransactionIds(owner.id, gym.key)).toHaveLength(
				gym.transactionCount,
			);
			expect(dating).not.toHaveBeenCalled();
			expect((await list(ownerAgent)).series.find(({key}) => key === gym.key)?.hidden).toBe(true);
			dating.mockClear();
			await hide(ownerAgent, gym.key, false).expect(204);
			expect(dating).not.toHaveBeenCalled();
			expect(detect).not.toHaveBeenCalled();

			const extra = await fixtures.createTransactions(
				ownerBankAccount,
				monthly('16', '-7.00', 'Example Cache Bill', {category: 'SERVICES'}),
			);
			expect(byName((await list(ownerAgent)).series, 'Example Cache Bill')).toHaveLength(1);
			expect(detect).toHaveBeenCalled();

			detect.mockClear();
			await fixtures.transactions
				.createQueryBuilder()
				.update()
				.set({category: 'GROCERIES', updatedAt: () => '"updatedAt"'})
				.whereInIds(extra.map(({id}) => id))
				.execute();
			expect(byName((await list(ownerAgent)).series, 'Example Cache Bill')).toEqual([]);
			expect(detect).toHaveBeenCalled();
			await fixtures.transactions.delete(extra.map(({id}) => id));

			const annual = await fixtures.createTransactions(
				ownerBankAccount,
				['2025-09-21', '2026-09-21'].map((date) =>
					bookedRow(date, '-60.00', {
						counterpartyName: 'Example Cache Annual',
						description: 'Example Cache Annual',
						category: 'SERVICES',
					}),
				),
			);
			expect(byName((await list(ownerAgent)).series, 'Example Cache Annual')).toHaveLength(1);
			await fixtures.transactions
				.createQueryBuilder()
				.update()
				.set({
					category: 'GROCERIES',
					description: 'SERVICES|Example Cache Annual',
					updatedAt: () => '"updatedAt"',
				})
				.whereInIds(annual.map(({id}) => id))
				.execute();
			expect(byName((await list(ownerAgent)).series, 'Example Cache Annual')).toEqual([]);
			await fixtures.transactions.delete(annual.map(({id}) => id));

			const probeConnection = await fixtures.createConnection(owner);
			const probeAccount = await fixtures.createBankAccount(probeConnection);
			const [probe, other] = await fixtures.createTransactions(
				probeAccount,
				monthly('22', '-6.00', 'Example Probe Bill', {category: 'SERVICES'}),
			);
			const inputs: Array<Partial<Record<keyof BankTransaction, unknown>>> = [
				{bankAccountId: ownerBankAccount.id},
				{bookingDate: '2026-05-23'},
				{merchantKey: 'EXPENSE:example probe renamed'},
				{currency: 'USD'},
				{amount: '-6.50'},
				{amountInBaseCurrency: '-6.25'},
				{displayDescription: 'Example Probe Renamed'},
				{category: 'UTILITIES'},
				{description: 'Example Probe Text'},
				{counterpartyName: 'Example Probe Payee'},
				{counterpartyIban: 'NL91ABNA0417164300'},
				{transactionType: 'TRANSFER'},
				{transactionStatus: 'PDNG'},
				{creditDebitIndicator: 'CRDT'},
				{financialEventType: CURRENCY_EXCHANGE_EVENT.financialEventType},
				{ownTransferEvidence: 'IBAN'},
			];
			for (const input of inputs) {
				await list(ownerAgent);
				detect.mockClear();
				await fixtures.transactions.update(probe.id, input as QueryDeepPartialEntity<BankTransaction>);
				await list(ownerAgent);
				expect([input, detect.mock.calls.length]).toEqual([input, 1]);
			}
			await list(ownerAgent);
			detect.mockClear();
			await fixtures.transactions
				.createQueryBuilder()
				.insert()
				.values({...(await fixtures.transactions.findOneByOrFail({id: other.id})), amount: '-6.40'})
				.orUpdate(['amount'], ['id'])
				.execute();
			await list(ownerAgent);
			expect(detect).toHaveBeenCalledTimes(1);
			detect.mockClear();
			await fixtures.transactions.update(other.id, {
				categoryStatus: 'FAILED',
				categoryLastError: 'Example failure',
				categoryUpdatedAt: new Date(),
				financialEventRuleVersion: 'example-rules',
				ownTransferCounterpartId: probe.id,
				ownTransferOverride: 'UNMARKED',
			});
			await list(ownerAgent);
			expect(detect).not.toHaveBeenCalled();
			expect(byName((await list(ownerAgent)).series, 'Example Probe Bill')).toHaveLength(1);
			await fixtures.connections.delete(probeConnection.id);
			expect(byName((await list(ownerAgent)).series, 'Example Probe Bill')).toEqual([]);
			expect(detect).toHaveBeenCalledTimes(1);
			await fixtures.transactions.delete(probe.id);
		} finally {
			dating.mockRestore();
			detect.mockRestore();
		}
	});

	it('reads the same series from a stored detection as from a fresh one after any writes', async () => {
		const {owner: probeOwner, connection, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const service = app.get(RecurringSeriesService);
		const snapshots: Repository<RecurringSnapshot> = app.get(getRepositoryToken(RecurringSnapshot));
		const dataSource = app.get(DataSource);
		const accounts = [bankAccount, await fixtures.createBankAccount(connection)];
		const names = ['Example Rent', 'Example Power', 'Example Club', 'Example Insurance'];
		let state = 20261113;
		const next = () => {
			state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
			return state / 4_294_967_296;
		};
		const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)];
		const ids: string[] = [];
		for (const name of names) {
			const rows = await fixtures.createTransactions(
				pick(accounts),
				monthly(pick(['05', '12', '20']), pick(['-25.00', '-40.00']), name, {merchantKey: `EXPENSE:${name}`}),
			);
			ids.push(...rows.map(({id}) => id));
		}
		const read = async () => JSON.parse(JSON.stringify(await service.list(probeOwner, AS_OF)));
		const detect = jest.spyOn(detection, 'detectUndatedRecurringSeries');
		try {
			for (let round = 0; round < 40; round++) {
				const id = pick(ids);
				const write = pick([
					{amount: pick(['-25.00', '-26.00', '-40.00'])},
					{
						bookingDate: `2026-${pick(['05', '06', '07', '08', '09', '10'])}-${pick(['05', '06', '12', '20'])}`,
					},
					{counterpartyName: pick([null, ...names])},
					{displayDescription: pick(names)},
					{category: pick(['SERVICES', 'SHOPPING', 'REFUND', null])},
					{transactionStatus: pick(['BOOK', 'PDNG'])},
					{bankAccountId: pick(accounts).id},
					{categoryStatus: pick(['PENDING', 'DONE'])},
				] as const);
				await fixtures.transactions.update(id, write as QueryDeepPartialEntity<BankTransaction>);
				if (round % 4 === 3) {
					const stored = await read();
					await snapshots.delete({accountId: probeOwner.id});
					detect.mockClear();
					expect(await read()).toEqual(stored);
					expect(detect).toHaveBeenCalledTimes(1);
				}
			}
			const notes = async () =>
				(
					await dataSource.query(
						`SELECT COUNT(*)::int AS "count" FROM "bank_history_changes" WHERE "accountId" = $1`,
						[probeOwner.id],
					)
				)[0].count as number;
			for (let write = 0; (await notes()) <= 32; write++) {
				await fixtures.transactions.update(ids[0], {amount: write % 2 ? '-25.00' : '-25.01'});
			}
			const stored = await read();
			expect(await notes()).toBe(1);
			detect.mockClear();
			expect(await read()).toEqual(stored);
			expect(detect).not.toHaveBeenCalled();

			for (const amount of ['-25.02', '-25.03', '-25.00']) await fixtures.transactions.update(ids[1], {amount});
			const beforeDaily = await read();
			expect(await notes()).toBe(4);
			await app
				.get(BankTransactionAmountConversionProcessor)
				.process({name: RECOMPUTE_OWN_TRANSFERS_JOB} as Job<BankTransactionAmountConversionJobData>);
			expect(await notes()).toBe(1);
			detect.mockClear();
			expect(await read()).toEqual(beforeDaily);
			expect(detect).not.toHaveBeenCalled();
			await fixtures.transactions.update(ids[1], {amount: '-25.04'});
			await read();
			expect(detect).toHaveBeenCalledTimes(1);
		} finally {
			detect.mockRestore();
			await fixtures.connections.delete(connection.id);
		}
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
