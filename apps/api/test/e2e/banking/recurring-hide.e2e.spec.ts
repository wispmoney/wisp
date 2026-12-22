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

describe('Hide a recurring series', () => {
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
});
