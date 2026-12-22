import {DataSource} from 'typeorm';

import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';

import {getApp} from '../../setup/e2e.setup';
import {bankRow} from '../../utils/bank-rows';
import {
	MONTHS,
	createRecurringOwner,
	createSyncedRecurringOwner,
	sepaNaming,
	storedRows,
} from '../../utils/recurring-utils';

function monthsLater(date: string, months: number): string {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1 + months, day)).toISOString().slice(0, 10);
}

function daysLater(date: string, days: number): string {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

describe('Recurring series of a renamed payee', () => {
	jest.setTimeout(30_000);

	afterEach(() => jest.restoreAllMocks());

	const hidesOf = (accountId: string) =>
		getApp().get(DataSource).getRepository(RecurringSeriesHide).findBy({accountId});

	const paidTo = (payee: string) => (date: string, amount: string, counterpartyName: string) =>
		bankRow(date, amount, {category: 'SERVICES', counterpartyName, description: sepaNaming(payee)});

	it('links a renamed payee from bank evidence for each owner separately, keeping source rows unchanged', async () => {
		const payment = paidTo('Example Renamed Current');
		const rows = MONTHS.map((month, index) =>
			index < 3
				? payment(`${month}-03`, '-40.00', 'Example Renamed Legacy')
				: payment(`${month}-03`, '-68.00', 'Example Renamed Current'),
		);
		const owner = await createRecurringOwner(rows);
		const other = await createRecurringOwner(rows);
		const before = await storedRows(owner.ids);

		const listed = await owner.expenses();

		const linked = {name: 'Example Renamed Current', transactionCount: 6, monthlyEquivalent: '68.00'};
		expect(listed.series).toEqual([expect.objectContaining(linked)]);
		expect(listed.monthlyTotal).toBe('68.00');
		const [{key}] = listed.series;
		const otherSeries = (await other.expenses()).series;
		expect(otherSeries).toEqual([expect.objectContaining(linked)]);
		expect(otherSeries[0].key).not.toBe(key);
		expect(await owner.drill(key)).toEqual([...owner.ids].sort());
		await owner.hide(key).expect(204);
		expect((await owner.expenses()).monthlyTotal).toBe('0.00');
		expect(await storedRows(owner.ids)).toEqual(before);
		await owner.hide(key, false).expect(204);
		expect(await owner.expenses()).toEqual(listed);
	});

	it.each([
		{
			history: 'interleaved names',
			nameCount: 3,
			oldCount: 0,
			oldAccount: 0,
			amounts: ['50.00', '25.00', '100.00', '75.00', '40.00', '60.00'],
			cost: '55.00',
			usual: '55.00',
			due: '2023-01-10',
		},
		{
			history: 'a long history in the same account',
			nameCount: 2,
			oldCount: 24,
			oldAccount: 0,
			amounts: ['50.00', '25.00', '100.00', '75.00'],
			cost: '62.50',
			usual: '50.00',
			due: '2022-11-10',
		},
		{
			history: 'a long history in another account',
			nameCount: 2,
			oldCount: 24,
			oldAccount: 1,
			amounts: ['50.00', '25.00', '100.00', '75.00'],
			cost: '62.50',
			usual: '50.00',
			due: '2022-11-10',
		},
	])(
		'keeps the cost, hiding and exact payments of the current names with $history',
		async ({nameCount, oldCount, oldAccount, amounts, cost, usual, due}) => {
			const payment = paidTo('Example Complete Period');
			const variant = (index: number) => `Example Complete Period Variant ${index % nameCount}`;
			const owner = await createSyncedRecurringOwner(
				amounts.map((amount, index) => payment(monthsLater('2022-07-10', index), `-${amount}`, variant(index))),
				[],
			);
			const current = {
				amountKind: 'VARIABLE',
				typicalAmount: cost,
				monthlyEquivalent: cost,
				nextExpectedDate: due,
				status: 'ACTIVE',
				hidden: false,
			};
			expect(await owner.expenses(due)).toMatchObject({
				monthlyTotal: cost,
				series: [{...current, transactionCount: amounts.length}],
			});

			const previous =
				oldCount === 0
					? []
					: await owner.pay(
							Array.from({length: oldCount}, (_, index) =>
								payment(
									monthsLater('2020-07-03', index),
									'-16.00',
									'Example Complete Period Historical',
								),
							),
							oldAccount,
						);
			const ids = [...previous, ...owner.ids];
			const linked = await owner.expenses(due);
			expect(linked).toMatchObject({
				monthlyTotal: cost,
				series: [{...current, transactionCount: ids.length}],
			});
			expect(linked.series).toHaveLength(1);
			expect(await owner.expenses(due)).toEqual(linked);
			const [{key}] = linked.series;
			expect(await owner.drill(key)).toEqual([...ids].sort());
			expect(await hidesOf(owner.id)).toEqual([]);

			const returnedName =
				previous.length > 0 && oldAccount === 0 ? 'Example Complete Period Historical' : variant(0);
			ids.push(...(await owner.pay([payment(due, '-50.00', returnedName)])));
			const continuedDue = monthsLater(due, 1);
			const continued = await owner.expenses(due);
			expect(continued.series).toEqual([
				expect.objectContaining({
					key,
					amountKind: 'VARIABLE',
					typicalAmount: usual,
					monthlyEquivalent: '50.00',
					transactionCount: ids.length,
					nextExpectedDate: continuedDue,
					status: 'ACTIVE',
					hidden: false,
				}),
			]);
			expect(continued.monthlyTotal).toBe('50.00');
			expect((await owner.expenses(continuedDue)).monthlyTotal).toBe(usual);
			expect(await owner.drill(key)).toEqual([...ids].sort());

			await owner.hide(key).expect(204);
			expect((await owner.expenses(due)).series).toEqual([expect.objectContaining({key, hidden: true})]);
			const dismissed = await hidesOf(owner.id);
			expect(dismissed).toEqual([expect.objectContaining({seriesKey: key, transactionIds: ids})]);
			const rows = await storedRows(ids);
			const next = await owner.pay([payment(continuedDue, '-50.00', returnedName)]);
			const after = await owner.expenses(continuedDue);
			expect(after.series).toEqual([
				expect.objectContaining({
					key,
					transactionCount: ids.length + 1,
					status: 'ACTIVE',
					hidden: true,
				}),
			]);
			expect(after.monthlyTotal).toBe('0.00');
			expect(await owner.drill(key)).toEqual([...ids, ...next].sort());

			const afterGrace = daysLater(after.series[0].nextExpectedDate, 6);
			const late = await owner.pay([payment(afterGrace, '-50.00', returnedName)]);
			expect((await owner.expenses(afterGrace)).series).toEqual([
				expect.objectContaining({key, hidden: false, status: 'ACTIVE', transactionCount: ids.length + 2}),
			]);
			expect(await owner.drill(key)).toEqual([...ids, ...next, ...late].sort());
			expect(await hidesOf(owner.id)).toEqual(dismissed);
			expect(await storedRows(ids)).toEqual(rows);
		},
	);

	const VARYING = {
		amounts: ['-50.00', '-25.00', '-100.00', '-75.00'],
		amountKind: 'VARIABLE',
		cost: '62.50',
		laterCost: '50.00',
	};
	const FIXED = {
		amounts: ['-17.00', '-17.00', '-17.00', '-17.00'],
		amountKind: 'FIXED',
		cost: '17.00',
		laterCost: '17.00',
	};

	it.each([
		{stream: 'variable bills in another account', ...VARYING, alternateNames: false, oldAccount: 1},
		{stream: 'alternating names in another account', ...FIXED, alternateNames: true, oldAccount: 1},
		{stream: 'variable alternating names in the same account', ...VARYING, alternateNames: true, oldAccount: 0},
		{stream: 'fixed alternating names in the same account', ...FIXED, alternateNames: true, oldAccount: 0},
	])(
		'keeps the current stream’s amounts, due date and grace when an earlier name is linked to $stream',
		async ({amounts, amountKind, cost, laterCost, alternateNames, oldAccount}) => {
			const name = 'Example Current Stream';
			const oldName = 'Example Previous Stream';
			const payment = paidTo(name);
			const nameAt = (index: number) => (alternateNames && index % 2 === 0 ? `${name} Alternate` : name);
			const owner = await createSyncedRecurringOwner(
				amounts.map((amount, index) => payment(monthsLater('2022-07-10', index), amount, nameAt(index))),
				[],
			);
			const current = {
				name,
				amountKind,
				typicalAmount: cost,
				monthlyEquivalent: cost,
				nextExpectedDate: '2022-11-10',
			};
			const [baseline] = (await owner.expenses('2022-11-10')).series;
			expect(baseline).toMatchObject({...current, transactionCount: 4, status: 'ACTIVE'});
			expect(await owner.drill(baseline.key)).toEqual([...owner.ids].sort());

			const previous = await owner.pay(
				Array.from({length: 6}, (_, index) => payment(monthsLater('2022-01-03', index), '-16.00', oldName)),
				oldAccount,
			);
			const ids = [...previous, ...owner.ids];
			const [{key}] = (await owner.expenses('2022-11-10')).series;
			for (const {asOf, status, flags, monthlyTotal} of [
				{asOf: '2022-11-10', status: 'ACTIVE', flags: [], monthlyTotal: cost},
				{asOf: '2022-11-11', status: 'ACTIVE', flags: ['LATE'], monthlyTotal: cost},
				{asOf: '2022-11-15', status: 'ACTIVE', flags: ['LATE'], monthlyTotal: cost},
				{asOf: '2022-11-16', status: 'ENDED', flags: [], monthlyTotal: '0.00'},
			]) {
				const listed = await owner.expenses(asOf);
				expect(listed.series).toEqual([
					expect.objectContaining({
						...current,
						key,
						status,
						flags,
						transactionCount: ids.length,
						firstDate: '2022-01-03',
						lastDate: '2022-10-10',
						hidden: false,
					}),
				]);
				expect(listed.monthlyTotal).toBe(monthlyTotal);
			}
			expect(await owner.drill(key)).toEqual([...ids].sort());

			await owner.hide(key).expect(204);
			const dismissed = await hidesOf(owner.id);
			expect(dismissed).toEqual([expect.objectContaining({seriesKey: key, transactionIds: ids})]);
			const rows = await storedRows(ids);
			const returnedName = oldAccount === 0 ? oldName : nameAt(0);
			const later = {key, amountKind, typicalAmount: laterCost, monthlyEquivalent: laterCost, status: 'ACTIVE'};
			const next = await owner.pay([payment('2022-11-10', amounts[0], returnedName)]);
			const after = await owner.expenses('2022-11-11');
			expect(after.series).toEqual([
				expect.objectContaining({
					...later,
					hidden: true,
					transactionCount: ids.length + 1,
					nextExpectedDate: '2022-12-10',
				}),
			]);
			expect(after.monthlyTotal).toBe('0.00');
			expect(await owner.drill(key)).toEqual([...ids, ...next].sort());
			expect(await hidesOf(owner.id)).toEqual(dismissed);

			const late = await owner.pay([payment('2022-12-16', amounts[0], returnedName)]);
			expect((await owner.expenses('2022-12-16')).series).toEqual([
				expect.objectContaining({
					...later,
					hidden: false,
					transactionCount: ids.length + 2,
					nextExpectedDate: '2023-01-10',
				}),
			]);
			expect(await owner.drill(key)).toEqual([...ids, ...next, ...late].sort());
			expect(await hidesOf(owner.id)).toEqual(dismissed);
			expect(await storedRows(ids)).toEqual(rows);
		},
	);

	it('keeps the due date of the current name through a price change when an earlier name is linked', async () => {
		const name = 'Example Reconciled Current Prices';
		const payment = paidTo(name);
		const owner = await createSyncedRecurringOwner([
			...Array.from({length: 5}, (_, index) => payment(monthsLater('2016-07-24', index), '-70.00', name)),
			...['2016-12-19', '2017-01-17', '2017-02-15', '2017-03-13'].map((date) => payment(date, '-21.00', name)),
		]);
		const current = {
			name,
			amountKind: 'FIXED',
			typicalAmount: '21.00',
			monthlyEquivalent: '21.00',
			nextExpectedDate: '2017-04-24',
			status: 'ACTIVE',
		};
		expect((await owner.expenses('2017-04-24')).series).toEqual([
			expect.objectContaining({...current, transactionCount: 9}),
		]);
		const later = await owner.pay([
			...Array.from({length: 6}, (_, index) =>
				payment(monthsLater('2016-01-03', index), '-20.00', 'Example Reconciled Legacy Prices'),
			),
			...['2016-02-20', '2016-08-24'].map((date) => payment(date, '-0.10', name)),
		]);
		const ids = [...later.slice(0, 6), ...owner.ids];
		const allIds = [...later, ...owner.ids];
		const rows = await storedRows(allIds);

		const linked = await owner.expenses('2017-04-24');

		expect(linked.series).toEqual([expect.objectContaining({...current, transactionCount: ids.length})]);
		expect(linked.monthlyTotal).toBe('21.00');
		const [{key}] = linked.series;
		expect(await owner.drill(key)).toEqual([...ids].sort());
		await owner.hide(key).expect(204);
		expect(await owner.expenses('2017-04-24')).toMatchObject({
			monthlyTotal: '0.00',
			series: [{key, hidden: true}],
		});
		const saved = await hidesOf(owner.id);
		expect(saved).toEqual([expect.objectContaining({transactionIds: ids})]);
		const next = await owner.pay([payment('2017-04-24', '-21.00', name)]);
		const after = await owner.expenses('2017-04-25');
		expect(after.series).toEqual([
			expect.objectContaining({
				key,
				hidden: true,
				monthlyEquivalent: '21.00',
				nextExpectedDate: '2017-05-24',
				status: 'ACTIVE',
				transactionCount: ids.length + 1,
			}),
		]);
		expect(after.monthlyTotal).toBe('0.00');
		expect(await owner.drill(key)).toEqual([...ids, ...next].sort());
		expect(await hidesOf(owner.id)).toEqual(saved);
		expect(await storedRows(allIds)).toEqual(rows);
	});
});
