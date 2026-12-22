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

describe('Stored recurring detection', () => {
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
});
