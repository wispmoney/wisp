import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource, type QueryDeepPartialEntity, Repository, SelectQueryBuilder} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {
	BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE,
	RECOMPUTE_OWN_TRANSFERS_JOB,
} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion-queue.constants';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {RECURRING_DETECTION_RULES_VERSION} from '@modules/banking/recurring/recurring-series.service';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';

import {getApp} from '../../setup/e2e.setup';
import {bankingRepositories} from '../../utils/banking-repositories';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob} from '../../utils/job-utils';
import {deleteStoredRow} from '../../utils/named-rows';
import {aroundQuery, queriesWith} from '../../utils/query-utils';
import {
	AS_OF,
	bill,
	bills,
	createRecurringOwner,
	createSyncedRecurringOwner,
	monthly,
	restartedRecurringSeries,
} from '../../utils/recurring-utils';

const HISTORY_VERSION_READ = 'bank_history_changes';

describe('Recurring detection snapshot', () => {
	jest.setTimeout(30_000);

	beforeAll(listenOnLoopback);

	afterEach(() => jest.restoreAllMocks());

	const snapshots = () => getApp().get(DataSource).getRepository(RecurringSnapshot);

	// PostgreSQL: gives a row a new xmin each time it is written.
	async function storedDetection(accountId: string): Promise<string> {
		const [row] = await getApp()
			.get(DataSource)
			.query<{version: string}[]>(
				'SELECT xmin::text AS version FROM recurring_snapshots WHERE "accountId" = $1',
				[accountId],
			);
		return row.version;
	}

	async function writeStoredColumns(
		id: string,
		values: Partial<Record<keyof BankTransaction, unknown>>,
	): Promise<void> {
		await bankingRepositories().transactionRows.update(id, values as QueryDeepPartialEntity<BankTransaction>);
	}

	it('answers with a payment a sync adds after detection, and stores what detection read', async () => {
		const name = 'Example Snapshot Race';
		const owner = await createSyncedRecurringOwner(monthly('12', '-40.00', name).slice(0, 3));
		const paid: string[] = [];
		aroundQuery(HISTORY_VERSION_READ, {
			after: async () => {
				paid.push(...(await owner.pay([bill('2026-08-12', '-40.00', name)])));
			},
		});

		const during = await owner.named(name, '2026-08-20');

		expect(paid).toHaveLength(1);
		expect(during).toEqual([expect.objectContaining({transactionCount: 4})]);
		expect(await snapshots().findOneByOrFail({accountId: owner.id})).toMatchObject({
			payload: {series: [{transactionIds: owner.ids}]},
		});
		const [after] = await owner.named(name, '2026-08-20');
		expect([after]).toEqual(during);
		expect(await owner.drill(after.key)).toEqual([...owner.ids, ...paid].sort());
		await deleteStoredRow(paid[0]);
		const [again] = await owner.named(name, '2026-08-20');
		expect(again.transactionCount).toBe(3);
		expect(await owner.drill(again.key)).toEqual([...owner.ids].sort());
	});

	it.each(['version', 'rows', 'commit', 'upsert'] as const)('retries after a failed snapshot %s', async (phase) => {
		const owner = await createRecurringOwner(monthly('12', '-40.00', 'Example Snapshot Retry').slice(0, 3));
		if (phase === 'upsert')
			jest.spyOn(
				getApp().get<Repository<RecurringSnapshot>>(getRepositoryToken(RecurringSnapshot)),
				'upsert',
			).mockRejectedValueOnce(new Error('Synthetic snapshot write failure'));
		const read = SelectQueryBuilder.prototype.getRawMany;
		let armed = true;
		jest.spyOn(SelectQueryBuilder.prototype, 'getRawMany').mockImplementation(async function (
			this: SelectQueryBuilder<BankTransaction>,
		) {
			const owned = this.getParameters().accountId === owner.id;
			const version = this.getQuery().includes(HISTORY_VERSION_READ);
			if (armed && owned && ((phase === 'version' && version) || (phase === 'rows' && !version))) {
				armed = false;
				throw new Error('Synthetic snapshot read failure');
			}
			const result = await read.call(this);
			if (armed && owned && version && phase === 'commit') {
				armed = false;
				jest.spyOn(this.queryRunner!, 'commitTransaction').mockRejectedValueOnce(
					new Error('Synthetic snapshot commit failure'),
				);
			}
			return result;
		});

		await owner.agent.get('/recurring-series').query({asOf: AS_OF}).expect(500);

		jest.restoreAllMocks();
		expect((await owner.expenses()).series).toEqual([
			expect.objectContaining({transactionCount: 3, typicalAmount: '40.00'}),
		]);
	});

	it('keeps stored detections across restarts and detects again when the detection rules change', async () => {
		const owner = await createRecurringOwner([
			...monthly('03', '-29.99', 'Example Gym'),
			...bills(['2026-01-11', '2026-02-11', '2026-03-11'], '-24.00', 'Example Motion Ltd'),
			...bills(['2026-07-12', '2026-08-12', '2026-09-12', '2026-10-12'], '-25.00', 'Example Motion Exampletown'),
			...monthly('25', '2500.00', 'Example Employer', {category: 'INCOME'}),
		]);
		const app = getApp();
		const restarted = restartedRecurringSeries();
		const account = await app.get(DataSource).getRepository(Account).findOneByOrFail({id: owner.id});

		const before = await owner.lists();

		const payload = (await snapshots().findOneByOrFail({accountId: owner.id})).payload as {
			series: Record<string, unknown>[];
			pairs: {joined: Record<string, unknown>}[];
		};
		expect(payload.series.length).toBeGreaterThan(0);
		expect(payload.pairs).toHaveLength(1);
		const [{id: bankAccountId}] = owner.bankAccounts;
		for (const {series} of [before.expenses, before.income])
			for (const entry of series) expect(entry).toMatchObject({bankAccountId});
		for (const entry of [...payload.series, ...payload.pairs.map(({joined}) => joined)]) {
			expect(entry).not.toHaveProperty('monthlyEquivalent');
			expect(entry).not.toHaveProperty('status');
			expect(entry).not.toHaveProperty('flags');
		}
		const stored = await storedDetection(owner.id);
		expect(JSON.parse(JSON.stringify(await restarted.list(account, AS_OF)))).toEqual(before);
		expect(await storedDetection(owner.id)).toBe(stored);

		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": an earlier release stored this snapshot, without the account, and no writer stores its rules version now.
		const withoutAccount = ({bankAccountId: _, ...entry}: Record<string, unknown>) => entry;
		await snapshots().update(
			{accountId: owner.id},
			{
				rulesVersion: '19',
				payload: {
					series: payload.series.map(withoutAccount),
					pairs: payload.pairs.map((pair) => ({...pair, joined: withoutAccount(pair.joined)})),
				},
			},
		);
		expect(await owner.lists()).toEqual(before);
		expect(await snapshots().findOneByOrFail({accountId: owner.id})).toMatchObject({
			rulesVersion: RECURRING_DETECTION_RULES_VERSION,
			payload,
		});
	});

	it.each([
		{inputs: 'the same payments', later: [], count: 6},
		{inputs: 'a payment added meanwhile', later: [bill('2026-10-16', '-9.00', 'Example Shared Bill')], count: 7},
	])('stores one detection for overlapping reads, with $inputs', async ({later, count}) => {
		const owner = await createSyncedRecurringOwner(monthly('15', '-9.00', 'Example Shared Bill'));
		let versionReads = 0;
		let allRead!: () => void;
		const snapshotsStarted = new Promise<void>((resolve) => (allRead = resolve));
		let releaseFollowers!: () => void;
		const leaderFinished = new Promise<void>((resolve) => (releaseFollowers = resolve));
		const read = SelectQueryBuilder.prototype.getRawMany;
		jest.spyOn(SelectQueryBuilder.prototype, 'getRawMany').mockImplementation(async function (
			this: SelectQueryBuilder<BankTransaction>,
		) {
			const result = await read.call(this);
			if (this.getParameters().accountId !== owner.id || !this.getQuery().includes(HISTORY_VERSION_READ))
				return result;
			const position = ++versionReads;
			if (position === 3) allRead();
			if (position <= 3) await snapshotsStarted;
			if (position === 2 || position === 3) await leaderFinished;
			return result;
		});
		const pending = [owner.expenses(), owner.expenses(), owner.expenses()];
		try {
			const {first, followers} = await Promise.race(
				pending.map(async (read) => ({
					first: await read,
					followers: pending.filter((other) => other !== read),
				})),
			);
			expect(first.series).toEqual([expect.objectContaining({transactionCount: 6})]);
			const byLeader = await storedDetection(owner.id);
			if (later.length > 0) await owner.pay(later);
			const current = await owner.expenses();
			expect(current.series).toEqual([expect.objectContaining({transactionCount: count})]);
			const stored = await storedDetection(owner.id);
			expect(stored !== byLeader).toBe(later.length > 0);

			releaseFollowers();

			expect(await Promise.all(followers)).toEqual([current, current]);
			expect(await storedDetection(owner.id)).toBe(stored);
			expect(await owner.expenses()).toEqual(current);
			expect(await storedDetection(owner.id)).toBe(stored);
		} finally {
			allRead();
			releaseFollowers();
			await Promise.allSettled(pending);
		}
	});

	it("says which rows of a page belong to a recurring payment with one read of the stored detection, whatever the page size, leaves out what a detection wouldn't count, and never detects for it", async () => {
		const owner = await createRecurringOwner([
			...monthly('16', '-7.00', 'Example Cache Bill'),
			...monthly('17', '-9.00', 'Example Storage Bill'),
		]);
		const [{key}] = await owner.named('Example Cache Bill');
		await owner.hide(key).expect(204);
		const reads = queriesWith('recurring_');

		for (const [pageSize, shown] of [
			[5, 3],
			[50, 6],
		]) {
			reads.length = 0;
			expect(await owner.recurringRows(pageSize)).toHaveLength(shown);
			expect(reads).toHaveLength(1);
		}
		const stored = await snapshots().findOneByOrFail({accountId: owner.id});
		await bankingRepositories().transactionRows.update({id: owner.ids[0]}, {amount: '-8.00'});
		const shown = await owner.recurringRows();
		expect(shown).toHaveLength(6);
		await bankingRepositories().transactionRows.update({id: shown[0]}, {ownTransferEvidence: 'IBAN'});
		await bankingRepositories().transactionRows.update({id: shown[1]}, {leftOutOfTotals: true});
		expect(await owner.recurringRows()).toEqual(shown.slice(2));
		expect(await snapshots().findOneByOrFail({accountId: owner.id})).toEqual(stored);
	});

	it('says no row belongs to a recurring payment before a detection is stored or when other rules made it, and says so for a row in the answer that takes it out of the totals', async () => {
		const owner = await createRecurringOwner(monthly('16', '-7.00', 'Example Cache Bill'));
		expect(await owner.recurringRows()).toEqual([]);
		await owner.expenses();
		expect(await owner.recurringRows()).toEqual([...owner.ids].sort());

		const correct = async (change: string, body: object) =>
			(await owner.agent.patch(`/bank-transactions/${owner.ids[0]}/${change}`).send(body).expect(200)).body;
		expect(await correct('left-out-of-totals', {leftOutOfTotals: true})).toMatchObject({recurring: false});
		expect(await correct('left-out-of-totals', {leftOutOfTotals: false})).toMatchObject({recurring: true});
		expect(await correct('own-transfer', {override: 'MARKED'})).toMatchObject({recurring: false});

		await snapshots().update({accountId: owner.id}, {rulesVersion: 'other rules'});
		expect(await owner.recurringRows()).toEqual([]);
	});

	it('detects again when a payment arrives or changes category, not when a series is read, opened or hidden', async () => {
		const owner = await createSyncedRecurringOwner(monthly('16', '-7.00', 'Example Cache Bill').slice(0, 5));
		const before = await owner.lists();
		const [{key}] = before.expenses.series;
		const stored = await storedDetection(owner.id);

		expect(await owner.lists()).toEqual(before);
		expect(await owner.drill(key)).toHaveLength(5);
		await owner.hide(key).expect(204);
		expect((await owner.expenses()).series).toEqual([expect.objectContaining({key, hidden: true})]);
		await owner.hide(key, false).expect(204);
		expect(await owner.lists()).toEqual(before);
		expect(await storedDetection(owner.id)).toBe(stored);

		const paid = await owner.pay([bill('2026-10-16', '-7.00', 'Example Cache Bill')]);
		expect((await owner.expenses()).series).toEqual([expect.objectContaining({key, transactionCount: 6})]);
		expect(await storedDetection(owner.id)).not.toBe(stored);

		for (const id of [...owner.ids, ...paid])
			await owner.agent.patch(`/bank-transactions/${id}/category`).send({category: 'GROCERIES'}).expect(200);
		expect((await owner.expenses()).series).toEqual([]);
	});

	it('detects again after a write to any column it reads, not after one to a column it leaves out', async () => {
		const owner = await createRecurringOwner(
			monthly('22', '-6.00', 'Example Probe Bill'),
			monthly('03', '-29.99', 'Example Gym'),
		);
		const [probe, other] = owner.ids;
		const {transactionRows} = bankingRepositories();
		const detectsAfter = async (write: () => Promise<unknown>) => {
			await owner.lists();
			const stored = await storedDetection(owner.id);
			await write();
			await owner.lists();
			return (await storedDetection(owner.id)) !== stored;
		};
		const inputs: Array<Partial<Record<keyof BankTransaction, unknown>>> = [
			{bankAccountId: owner.bankAccounts[1].id},
			{bookingDate: '2026-05-23'},
			{merchantKey: 'EXPENSE:example probe renamed'},
			{currency: 'USD'},
			{amount: '-6.50'},
			{amountInBaseCurrency: '-6.25'},
			{displayDescription: 'Example Probe Renamed'},
			{category: 'HOUSING_AND_UTILITIES'},
			{description: 'Example Probe Text'},
			{category: 'GROCERIES', description: 'HOUSING_AND_UTILITIES|Example Probe Text'},
			{counterpartyName: 'Example Probe Payee'},
			{counterpartyIban: 'NL91ABNA0417164300'},
			{transactionType: 'TRANSFER'},
			{transactionStatus: 'PDNG'},
			{creditDebitIndicator: 'CRDT'},
			{financialEventType: 'CURRENCY_EXCHANGE'},
			{ownTransferEvidence: 'IBAN'},
		];

		const followed: typeof inputs = [];
		for (const input of inputs)
			if (await detectsAfter(() => writeStoredColumns(probe, input))) followed.push(input);

		expect(followed).toEqual(inputs);
		expect(
			await detectsAfter(async () =>
				transactionRows
					.createQueryBuilder()
					.insert()
					.values({...(await transactionRows.findOneByOrFail({id: other})), amount: '-6.40'})
					.orUpdate(['amount'], ['id'])
					.execute(),
			),
		).toBe(true);
		expect(
			await detectsAfter(() =>
				writeStoredColumns(other, {
					categoryStatus: 'FAILED',
					categoryLastError: 'Example failure',
					categoryUpdatedAt: new Date(),
					financialEventRuleVersion: 'example-rules',
					ownTransferCounterpartId: probe,
					ownTransferOverride: 'UNMARKED',
				}),
			),
		).toBe(false);
	});

	it('leaves out the series of a removed bank connection', async () => {
		const owner = await createRecurringOwner(monthly('22', '-6.00', 'Example Probe Bill'));
		expect((await owner.expenses()).series).toHaveLength(1);

		await owner.agent.delete(`/bank-connections/${owner.connectionId}`).send({confirmation: 'DELETE'}).expect(204);

		expect((await owner.expenses()).series).toEqual([]);
	});

	it('reads the same series from a stored detection as from a fresh one after any writes', async () => {
		let state = 20261113;
		const next = () => {
			state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
			return state / 4_294_967_296;
		};
		const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)];
		const names = ['Example Rent', 'Example Power', 'Example Club', 'Example Insurance'];
		const accounts: ReturnType<typeof monthly>[] = [[], []];
		for (const name of names)
			pick(accounts).push(...monthly(pick(['05', '12', '20']), pick(['-25.00', '-40.00']), name));
		const owner = await createRecurringOwner(...accounts);
		const {ids} = owner;
		const accountIds = owner.bankAccounts.map(({id}) => id);

		for (let check = 0; check < 10; check++) {
			for (let round = 0; round < 4; round++) {
				const write = pick([
					{amount: pick(['-25.00', '-26.00', '-40.00'])},
					{
						bookingDate: `2026-${pick(['05', '06', '07', '08', '09', '10'])}-${pick(['05', '06', '12', '20'])}`,
					},
					{counterpartyName: pick([null, ...names])},
					{displayDescription: pick(names)},
					{category: pick(['SERVICES', 'SHOPPING', 'REFUND', null])},
					{transactionStatus: pick(['BOOK', 'PDNG'])},
					{bankAccountId: pick(accountIds)},
					{categoryStatus: pick(['PENDING', 'DONE'])},
				]);
				await writeStoredColumns(pick(ids), write);
			}
			const stored = await owner.lists();
			await snapshots().delete({accountId: owner.id});
			expect(await owner.lists()).toEqual(stored);
		}
	});

	it('folds its notes of changes on a read after many, and once a day, without detecting again', async () => {
		const owner = await createRecurringOwner(monthly('05', '-25.00', 'Example Rent'));
		const [first, second] = owner.ids;
		const notes = async () => {
			const [{count}] = await getApp()
				.get(DataSource)
				.query<{count: number}[]>(
					'SELECT COUNT(*)::int AS count FROM bank_history_changes WHERE "accountId" = $1',
					[owner.id],
				);
			return count;
		};
		for (let write = 0; (await notes()) <= 32; write++)
			await writeStoredColumns(first, {amount: write % 2 ? '-25.00' : '-25.01'});

		const folded = await owner.lists();

		expect(await notes()).toBe(1);
		const stored = await storedDetection(owner.id);
		expect(await owner.lists()).toEqual(folded);
		expect(await storedDetection(owner.id)).toBe(stored);

		for (const amount of ['-25.02', '-25.03', '-25.00']) await writeStoredColumns(second, {amount});
		const beforeDaily = await owner.lists();
		expect(await notes()).toBe(4);
		const storedBeforeDaily = await storedDetection(owner.id);
		await runJob({queue: BANK_TRANSACTION_AMOUNT_CONVERSION_QUEUE, job: RECOMPUTE_OWN_TRANSFERS_JOB});
		expect(await notes()).toBe(1);
		expect(await owner.lists()).toEqual(beforeDaily);
		expect(await storedDetection(owner.id)).toBe(storedBeforeDaily);

		await writeStoredColumns(second, {amount: '-25.04'});
		await owner.lists();
		expect(await storedDetection(owner.id)).not.toBe(storedBeforeDaily);
	});
});
