import {getRepositoryToken} from '@nestjs/typeorm';
import type {RecurringSeries} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {RecurringContinuationUnlink} from '@modules/banking/recurring/recurring-continuation-unlink.entity';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';
import {
	RECURRING_DETECTION_RULES_VERSION,
	RecurringSeriesService,
} from '@modules/banking/recurring/recurring-series.service';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';
import {ReportScopeService} from '@modules/banking/reports/report-scope.service';

import {getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {listenOnLoopback} from '../../utils/http-server';
import {deleteStoredRow} from '../../utils/named-rows';
import {createOwner} from '../../utils/owner';
import {
	bills,
	byName,
	createRecurringOwner,
	createSyncedRecurringOwner,
	monthly,
	paymentsOf,
	recurringOf,
	storedRows,
} from '../../utils/recurring-utils';
import {refusal} from '../../utils/refusal';

const FIRST_NAME = 'Example Motion Ltd';
const SECOND_NAME = 'Example Motion Exampletown';
const OLD_PAYEE = 'Transfer to ALEX-JO EXAMPLE';
const NEW_PAYEE = 'Alex Example';
const RENT_TEXT = 'Example rent';

describe('Recurring series continuations', () => {
	jest.setTimeout(30_000);

	beforeAll(listenOnLoopback);

	afterEach(() => jest.restoreAllMocks());

	const unlinksOf = (accountId: string) =>
		getApp().get(DataSource).getRepository(RecurringContinuationUnlink).findBy({accountId});
	const sorted = (ids: readonly string[]) => [...ids].sort();

	async function createRenamedPlan({newerAmount = '-25.00', alsoPaid = [] as ReturnType<typeof bills>} = {}) {
		const older = bills(['2026-01-11', '2026-02-11', '2026-03-11'], '-24.00', FIRST_NAME, {
			description: undefined,
		});
		const owner = await createSyncedRecurringOwner(
			[...older, ...alsoPaid],
			bills(['2026-07-12', '2026-08-12', '2026-09-12', '2026-10-12'], newerAmount, SECOND_NAME, {
				description: undefined,
			}),
		);
		return {...owner, older: owner.accountIds[0].slice(0, older.length), newer: owner.accountIds[1]};
	}

	const rentUnderOldName = (iban?: string) =>
		['2015-12-11', '2016-01-11', '2016-02-11', '2016-03-11'].map((date, index) =>
			bankRow(date, index === 0 ? '-420.00' : '-480.00', {
				description: OLD_PAYEE,
				transactionType: 'TRANSFER',
				category: 'HOUSING_AND_UTILITIES',
				counterpartyIban: iban,
			}),
		);
	const rentUnderNewName = (dates: readonly string[], iban?: string) =>
		dates.map((date) =>
			bankRow(date, '-480.00', {
				counterpartyName: NEW_PAYEE,
				description: RENT_TEXT,
				transactionType: 'TRANSFER',
				category: 'HOUSING_AND_UTILITIES',
				counterpartyIban: iban,
			}),
		);

	async function createRentPayer(newDates: readonly string[]) {
		const extras = ['2016-01-18', '2016-02-24', '2016-03-19', '2016-04-02'].map((date, index) =>
			bankRow(date, `-${13 + index * 7}.00`, {
				...(index % 2
					? {counterpartyName: NEW_PAYEE, description: 'Example shared purchase', category: 'SHOPPING'}
					: {description: OLD_PAYEE, category: 'TRANSFER_OUT'}),
				transactionType: 'TRANSFER',
			}),
		);
		const owner = await createSyncedRecurringOwner([
			...rentUnderOldName(),
			...rentUnderNewName(newDates),
			...extras,
		]);
		const newEnd = 4 + newDates.length;
		return {
			...owner,
			older: owner.ids.slice(0, 4),
			newer: owner.ids.slice(4, newEnd),
			extras: owner.ids.slice(newEnd),
		};
	}

	it('links a renamed history automatically, and unlinks or links it again on request', async () => {
		const owner = await createRenamedPlan();
		const {older, newer} = owner;
		const rows = await storedRows(owner.ids);
		const renamed = {
			previousName: FIRST_NAME,
			previousFirstDate: '2026-01-11',
			previousLastDate: '2026-03-11',
		};

		const linked = await owner.expenses();

		expect(linked.series).toEqual([
			expect.objectContaining({
				name: SECOND_NAME,
				transactionCount: 7,
				firstDate: '2026-01-11',
				lastDate: '2026-10-12',
				typicalAmount: '25.00',
				nextExpectedDate: '2026-11-12',
				status: 'ACTIVE',
				hidden: false,
				continuation: {...renamed, linked: true},
			}),
		]);
		expect(linked.monthlyTotal).toBe('25.00');
		const [joined] = linked.series;
		expect(await owner.drill(joined.key)).toEqual(sorted(owner.ids));
		for (const id of [older[0], newer[0]])
			expect(await owner.detail(id)).toEqual({
				key: joined.key,
				cadence: joined.cadence,
				status: 'ACTIVE',
				nextExpectedDate: joined.nextExpectedDate,
				payments: await paymentsOf(newer.slice(-3).reverse()),
			});
		await owner.link(joined.key, true).expect(404);

		await owner.link(joined.key, false).expect(204);
		const unlinked = await owner.expenses();
		expect(unlinked.series).toHaveLength(2);
		const [previous] = byName(unlinked.series, FIRST_NAME);
		const [current] = byName(unlinked.series, SECOND_NAME);
		expect(previous).toMatchObject({status: 'ENDED', transactionCount: 3, continuation: null});
		expect(current).toMatchObject({
			status: 'ACTIVE',
			transactionCount: 4,
			continuation: {...renamed, linked: false},
		});
		expect(unlinked.monthlyTotal).toBe('25.00');
		expect(await owner.drill(previous.key)).toEqual(sorted(older));
		expect(await owner.drill(current.key)).toEqual(sorted(newer));
		expect(await owner.detail(older[0])).toEqual({
			key: previous.key,
			cadence: previous.cadence,
			status: 'ENDED',
			nextExpectedDate: previous.nextExpectedDate,
			payments: await paymentsOf([...older].reverse()),
		});
		expect(await owner.detail(newer[0])).toMatchObject({
			key: current.key,
			status: 'ACTIVE',
			payments: await paymentsOf(newer.slice(-3).reverse()),
		});
		expect(await unlinksOf(owner.id)).toEqual([
			expect.objectContaining({olderTransactionIds: older, newerTransactionIds: newer}),
		]);
		await owner.link(current.key, false).expect(404);

		for (const key of [joined.key, current.key, previous.key]) {
			await owner.link(key, true).expect(204);
			expect((await owner.expenses()).series).toEqual([
				expect.objectContaining({
					key: joined.key,
					transactionCount: 7,
					continuation: {...renamed, linked: true},
				}),
			]);
			expect(await unlinksOf(owner.id)).toEqual([]);
			await owner.link(joined.key, false).expect(204);
		}
		expect(await storedRows(owner.ids)).toEqual(rows);
	});

	it('rejects a continuation answer that is invalid or for another owner’s series', async () => {
		const owner = await createRenamedPlan();
		const other = await createOwner();
		const [{key}] = (await owner.expenses()).series;

		await other.agent.patch(`/recurring-series/${key}/continuation`).send({linked: false}).expect(404);
		await owner.link('not-a-key', false).expect(400);
		await owner.agent.patch(`/recurring-series/${key}/continuation`).send({linked: 'MAYBE'}).expect(400);
		await owner.agent.patch(`/recurring-series/${key}/continuation`).send({}).expect(400);
		expect(await unlinksOf(owner.id)).toEqual([]);
	});

	const RENT_UNDER_NEW_NAME = [
		{
			count: 1,
			dates: ['2016-04-11'],
			asOf: '2016-04-17',
			due: '2016-05-11',
			lastGraceDay: '2016-05-16',
			ended: '2016-05-17',
		},
		{
			count: 2,
			dates: ['2016-04-11', '2016-05-11'],
			asOf: '2016-05-12',
			due: '2016-06-11',
			lastGraceDay: '2016-06-16',
			ended: '2016-06-17',
		},
	];

	it.each(RENT_UNDER_NEW_NAME)(
		'continues established rent after $count payments under a new name, for its owner only',
		async ({count, dates, asOf, due, lastGraceDay, ended}) => {
			const owner = await createRentPayer(dates);
			const other = await createOwner();
			const {older, newer, extras} = owner;

			const linked = await owner.expenses(asOf);

			expect(linked.series).toEqual([
				expect.objectContaining({
					name: RENT_TEXT,
					cadence: 'MONTHLY',
					amountKind: 'FIXED',
					typicalAmount: '480.00',
					latestAmount: '480.00',
					monthlyEquivalent: '480.00',
					transactionCount: 4 + count,
					firstDate: '2015-12-11',
					lastDate: dates.at(-1),
					nextExpectedDate: due,
					status: 'ACTIVE',
					flags: [],
					hidden: false,
					continuation: {
						previousName: OLD_PAYEE,
						previousFirstDate: '2015-12-11',
						previousLastDate: '2016-03-11',
						linked: true,
					},
				}),
			]);
			expect(linked.monthlyTotal).toBe('480.00');
			const [{key, cadence}] = linked.series;
			expect(await owner.detail(older[0], asOf)).toEqual({
				key,
				cadence,
				status: 'ACTIVE',
				nextExpectedDate: due,
				payments: await paymentsOf([...older, ...newer].slice(-3).reverse()),
			});
			for (const id of extras) expect(await owner.detail(id, asOf)).toBeNull();
			expect(await owner.drill(key)).toEqual(sorted([...older, ...newer]));
			expect(await owner.summary(asOf)).toMatchObject({
				expenseMonthlyTotal: '480.00',
				upcoming: [expect.objectContaining({key, typicalAmount: '480.00', nextExpectedDate: due})],
			});
			expect((await owner.expenses(lastGraceDay)).series).toEqual([
				expect.objectContaining({status: 'ACTIVE', flags: ['LATE']}),
			]);
			expect(await owner.expenses(ended)).toMatchObject({
				monthlyTotal: '0.00',
				series: [expect.objectContaining({status: 'ENDED', flags: []})],
			});
			await recurringOf(other.agent).link(key, false).expect(404, refusal(404, 'recurring_not_found'));
			await other.agent
				.get('/bank-transactions')
				.query({filter: {recurringSeriesKey: key}})
				.expect(404, refusal(404, 'recurring_not_found'));
		},
	);

	it.each(RENT_UNDER_NEW_NAME)(
		'keeps rent with $count payments under a new name unlinked through a conflicting payment, new detection rules, a restart and the next payment',
		async ({count, dates, asOf, due}) => {
			const owner = await createRentPayer(dates);
			const {older, newer} = owner;
			const rows = await storedRows(owner.ids);
			const [joined] = (await owner.expenses(asOf)).series;

			await owner.link(joined.key, false).expect(204);

			const split = await owner.expenses(asOf);
			expect(split.series).toHaveLength(2);
			expect(split.monthlyTotal).toBe('480.00');
			const [current] = byName(split.series, RENT_TEXT);
			expect(current).toMatchObject({
				transactionCount: count,
				status: 'ACTIVE',
				continuation: {linked: false},
			});
			expect(await owner.drill(current.key)).toEqual(sorted(newer));
			expect(await owner.drill(byName(split.series, OLD_PAYEE)[0].key)).toEqual(sorted(older));
			const saved = await unlinksOf(owner.id);
			expect(saved).toEqual([expect.objectContaining({olderTransactionIds: older, newerTransactionIds: newer})]);

			const [conflict] = await owner.pay(rentUnderNewName(['2016-04-12']));
			const conflicted = await owner.expenses(asOf);
			expect(byName(conflicted.series, OLD_PAYEE)).toEqual([expect.objectContaining({transactionCount: 4})]);
			expect(conflicted.series.filter(({continuation}) => continuation !== null)).toEqual([]);
			expect(await unlinksOf(owner.id)).toEqual(saved);
			await owner.link(current.key, true).expect(404, refusal(404, 'recurring_not_found'));
			await deleteStoredRow(conflict);
			expect(await owner.expenses(asOf)).toEqual(split);

			const app = getApp();
			const dataSource = app.get(DataSource);
			const snapshots = dataSource.getRepository(RecurringSnapshot);
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": an earlier release stored this snapshot, and no writer stores its rules version now.
			await snapshots.update({accountId: owner.id}, {rulesVersion: 'previous-rules'});
			expect(await owner.expenses(asOf)).toEqual(split);
			expect((await snapshots.findOneByOrFail({accountId: owner.id})).rulesVersion).toBe(
				RECURRING_DETECTION_RULES_VERSION,
			);
			const account = await dataSource.getRepository(Account).findOneByOrFail({id: owner.id});
			const restarted = new RecurringSeriesService(
				bankingRepositories().transactionRows,
				app.get(getRepositoryToken(RecurringSeriesHide)),
				app.get(getRepositoryToken(RecurringContinuationUnlink)),
				snapshots,
				app.get(MerchantLogoService),
				app.get(ReportScopeService),
			);
			expect((await restarted.list(account, asOf)).expenses).toEqual(split);

			const [next] = await owner.pay(rentUnderNewName([due]));
			const nextRow = await storedRows([next]);
			expect(byName((await owner.expenses(due)).series, RENT_TEXT)).toEqual([
				expect.objectContaining({
					key: current.key,
					transactionCount: count + 1,
					continuation: expect.objectContaining({linked: false}),
				}),
			]);
			expect(await unlinksOf(owner.id)).toEqual(saved);
			expect(await owner.drill(current.key)).toEqual(sorted([...newer, next]));
			await owner.link(current.key, true).expect(204);
			expect((await owner.expenses(due)).series).toEqual([
				expect.objectContaining({
					transactionCount: 5 + count,
					continuation: expect.objectContaining({linked: true}),
				}),
			]);
			expect(await unlinksOf(owner.id)).toEqual([]);
			expect(await storedRows([next])).toEqual(nextRow);
			expect(await storedRows(owner.ids)).toEqual(rows);
		},
	);

	it.each(RENT_UNDER_NEW_NAME)(
		'does not continue rent when its $count payments under a new name go to another IBAN',
		async ({dates, asOf}) => {
			const owner = await createRecurringOwner([
				...rentUnderOldName('NL91ABNA0417164300'),
				...rentUnderNewName(dates, 'DE89370400440532013000'),
			]);

			const {series} = await owner.expenses(asOf);

			expect(series).toEqual([
				expect.objectContaining({name: OLD_PAYEE, transactionCount: 4, continuation: null}),
			]);
		},
	);

	it('hides a linked history as a whole, and unlinking keeps other series alone', async () => {
		const owner = await createRenamedPlan({
			alsoPaid: monthly('20', '-9.00', 'Example Other Club', {description: undefined}),
		});
		const visibility = (series: readonly RecurringSeries[]) => series.map(({name, hidden}) => [name, hidden]);
		const listed = await owner.expenses();
		const [joined] = byName(listed.series, SECOND_NAME);
		expect(joined).toMatchObject({transactionCount: 7});
		expect(listed.monthlyTotal).toBe('34.00');

		await owner.hide(joined.key).expect(204);
		const hidden = await owner.expenses();
		expect(visibility(hidden.series)).toEqual([
			['Example Other Club', false],
			[SECOND_NAME, true],
		]);
		expect(hidden.monthlyTotal).toBe('9.00');

		await owner.hide(joined.key, false).expect(204);
		await owner.link(joined.key, false).expect(204);
		const unlinked = await owner.expenses();
		expect(visibility(unlinked.series).sort()).toEqual([
			[SECOND_NAME, false],
			[FIRST_NAME, false],
			['Example Other Club', false],
		]);
		expect(unlinked.monthlyTotal).toBe('34.00');
	});

	it('keeps one answer when two clients unlink at the same moment', async () => {
		const owner = await createRenamedPlan();
		const [{key}] = (await owner.expenses()).series;

		const replies = await Promise.all([owner.link(key, false), owner.link(key, false)]);

		const [done, refused] = replies.sort((a, b) => a.status - b.status);
		expect(done.status).toBe(204);
		expect([refusal(409, 'recurring_changed'), refusal(404, 'recurring_not_found')]).toContainEqual(refused.body);
		expect(await unlinksOf(owner.id)).toHaveLength(1);
	});

	it('stops linking when an even older history makes the continuation ambiguous', async () => {
		const owner = await createRenamedPlan();
		const [joined] = (await owner.expenses()).series;
		expect(joined).toMatchObject({transactionCount: 7});

		await owner.pay(
			bills(['2025-08-10', '2025-09-10', '2025-10-10'], '-24.00', 'Example', {description: undefined}),
		);

		const {series} = await owner.expenses();
		expect(series.map(({name, continuation}) => ({name, continuation}))).toHaveLength(3);
		expect(series.map(({name, continuation}) => ({name, continuation}))).toEqual(
			expect.arrayContaining([
				{name: 'Example', continuation: null},
				{name: SECOND_NAME, continuation: null},
				{name: FIRST_NAME, continuation: null},
			]),
		);
		await owner.link(joined.key, false).expect(404);
	});

	it('links nothing when the later history’s price does not continue the earlier one', async () => {
		const owner = await createRenamedPlan({newerAmount: '-71.00'});

		const {series} = await owner.expenses();

		expect(series.map(({continuation}) => continuation)).toEqual([null, null]);
	});
});
