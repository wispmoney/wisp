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

describe('Recurring series of a renamed payee', () => {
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
});
