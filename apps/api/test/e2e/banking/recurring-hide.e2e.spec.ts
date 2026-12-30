import {ArrayContains, DataSource} from 'typeorm';

import {seriesKey} from '@modules/banking/recurring/recurring-series-detection';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';

import {getApp} from '../../setup/e2e.setup';
import {listenOnLoopback} from '../../utils/http-server';
import {
	MONTHS,
	bill,
	bills,
	byName,
	createRecurringOwner,
	createSyncedRecurringOwner,
	monthly,
	sepaNaming,
	storedRows,
} from '../../utils/recurring-utils';
import {refusal} from '../../utils/refusal';

describe('Hide a recurring series', () => {
	jest.setTimeout(30_000);

	beforeAll(listenOnLoopback);

	afterEach(() => jest.restoreAllMocks());

	const hides = () => getApp().get(DataSource).getRepository(RecurringSeriesHide);

	async function keyFrom(firstId: string): Promise<string> {
		const [{merchantKey}] = await storedRows([firstId]);
		return seriesKey(merchantKey!, 'EUR', firstId);
	}

	async function storeEarlierHides(accountId: string, parts: string[][]): Promise<void> {
		for (const transactionIds of parts)
			await hides().insert({accountId, seriesKey: await keyFrom(transactionIds[0]), transactionIds});
	}

	it('counts every series by default, and hides one from the totals and its rows without touching its transactions', async () => {
		const owner = await createRecurringOwner([
			...monthly('03', '-29.99', 'Example Gym'),
			...monthly('08', '-10.00', 'Example Streaming').slice(0, 5),
			bill('2026-10-08', '-11.50', 'Example Streaming'),
			bill('2026-10-09', '-23.45', 'Example Shop'),
		]);
		const gymIds = owner.ids.slice(0, MONTHS.length).sort();
		const seriesIds = owner.ids.slice(0, 2 * MONTHS.length).sort();
		const before = await owner.expenses();
		expect(await owner.recurringRows()).toEqual(seriesIds);
		expect(before).toMatchObject({monthlyTotal: '41.49', yearlyTotal: '497.88', unconvertedCount: 0});
		expect(before.series.map(({hidden}) => hidden)).toEqual([false, false]);
		const rows = await storedRows(owner.ids);
		const [streaming] = byName(before.series, 'Example Streaming');
		const streamingId = owner.ids[MONTHS.length];

		await owner.hide(streaming.key).expect(204);

		const after = await owner.expenses();
		expect(after.series.at(-1)).toMatchObject({key: streaming.key, hidden: true});
		expect(after).toMatchObject({monthlyTotal: '29.99', yearlyTotal: '359.88'});
		expect(await owner.detail(streamingId)).toBeNull();
		expect(await owner.recurringRows()).toEqual(gymIds);
		expect(await storedRows(owner.ids)).toEqual(rows);
		await owner.hide(streaming.key, false).expect(204);
		expect(await owner.expenses()).toEqual(before);
		expect(await owner.recurringRows()).toEqual(seriesIds);
		expect(await owner.detail(streamingId)).toMatchObject({key: streaming.key, status: 'ACTIVE'});
	});

	it('keeps one hide when two hides of the same series arrive at once', async () => {
		const owner = await createRecurringOwner(monthly('08', '-10.00', 'Example Streaming'));
		const [{key}] = (await owner.expenses()).series;
		for (let attempt = 0; attempt < 3; attempt++) {
			const responses = await Promise.all([owner.hide(key), owner.hide(key)]);
			expect(responses.map(({status}) => status)).toEqual([204, 204]);
			expect(await hides().countBy({accountId: owner.id, seriesKey: key})).toBe(1);
			await owner.hide(key, false).expect(204);
		}
	});

	it('rejects keys that are invalid, unknown or another owner’s', async () => {
		const owner = await createRecurringOwner(monthly('03', '-29.99', 'Example Gym'));
		const other = await createRecurringOwner(monthly('04', '-60.00', 'Example Club'));
		const [club] = (await other.expenses()).series;

		await owner.hide(club.key).expect(404);
		await owner.hide(club.key, false).expect(404);
		await owner.hide('0'.repeat(32)).expect(404, refusal(404, 'recurring_not_found'));
		await owner.hide('not-a-key').expect(400);
		await other.agent.patch(`/recurring-series/${club.key}/hidden`).send({hidden: 'MAYBE'}).expect(400);
		await other.agent.patch(`/recurring-series/${club.key}/hidden`).send({}).expect(400);
		await owner.agent.get('/recurring-series').expect(400);
		await owner.agent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: club.key}})
			.expect(404);
		expect(await other.named('Example Club')).toEqual([club]);
		expect((await owner.expenses()).series).toEqual([expect.objectContaining({hidden: false})]);
	});

	describe('when payments arrive later', () => {
		it('keeps a hidden series hidden until the owner shows it again', async () => {
			const owner = await createSyncedRecurringOwner([
				...monthly('08', '-10.00', 'Example Streaming').slice(0, 5),
				bill('2026-10-08', '-11.50', 'Example Streaming'),
			]);
			const [{key}] = await owner.named('Example Streaming');
			await owner.hide(key).expect(204);

			await owner.pay([bill('2026-10-16', '-11.50', 'Example Streaming')]);

			expect(await owner.named('Example Streaming')).toEqual([
				expect.objectContaining({key, hidden: true, transactionCount: 7}),
			]);
			await owner.hide(key, false).expect(204);
			expect(await owner.named('Example Streaming')).toEqual([expect.objectContaining({key, hidden: false})]);
		});

		it('keeps a series hidden when it is reclassified', async () => {
			const owner = await createSyncedRecurringOwner([
				bill('2026-06-20', '-10.00', 'Example Utility'),
				...bills(['2026-07-20', '2026-08-20'], '-20.00', 'Example Utility'),
			]);
			const [variable] = await owner.named('Example Utility');
			expect(variable).toMatchObject({amountKind: 'VARIABLE', transactionCount: 3});
			await owner.hide(variable.key).expect(204);

			await owner.pay([bill('2026-09-20', '-20.00', 'Example Utility')]);

			expect(await owner.named('Example Utility')).toEqual([
				expect.objectContaining({
					key: variable.key,
					amountKind: 'FIXED',
					hidden: true,
					transactionCount: 4,
					priceChange: {amount: '10.00', since: '2026-07-20'},
				}),
			]);
			await owner.hide(variable.key, false).expect(204);
			expect(await owner.named('Example Utility')).toEqual([expect.objectContaining({hidden: false})]);
		});

		it('keeps a split series hidden on one part only, so changing one leaves the other alone', async () => {
			const owner = await createSyncedRecurringOwner([
				bill('2026-05-21', '-20.00', 'Example Water'),
				bill('2026-06-21', '-10.00', 'Example Water'),
				bill('2026-07-21', '-20.00', 'Example Water'),
			]);
			const [variable] = await owner.named('Example Water');
			expect(variable).toMatchObject({amountKind: 'VARIABLE'});
			await owner.hide(variable.key).expect(204);

			const dates = ['2026-08-21', '2026-09-21', '2026-10-16'];
			await owner.pay([...bills(dates, '-10.00', 'Example Water'), ...bills(dates, '-20.00', 'Example Water')]);

			const parts = await owner.named('Example Water');
			expect(parts.map(({hidden}) => hidden).sort()).toEqual([false, true]);
			const hiddenKey = parts.find(({hidden}) => hidden)!.key;
			const otherKey = parts.find(({hidden}) => !hidden)!.key;
			await owner.hide(otherKey).expect(204);
			await owner.hide(otherKey, false).expect(204);
			const after = await owner.named('Example Water');
			expect(after.find(({key}) => key === hiddenKey)?.hidden).toBe(true);
			expect(after.find(({key}) => key === otherKey)?.hidden).toBe(false);
		});

		it('does not move a hide that was undone to the other part of a split', async () => {
			const owner = await createSyncedRecurringOwner([
				bill('2026-05-17', '-30.00', 'Example Supplier'),
				...bills(['2026-06-17', '2026-07-17'], '-20.00', 'Example Supplier'),
			]);
			const [variable] = await owner.named('Example Supplier');
			expect(variable).toMatchObject({amountKind: 'VARIABLE'});
			await owner.hide(variable.key).expect(204);

			const dates = ['2026-08-17', '2026-09-17', '2026-10-17'];
			await owner.pay([
				...bills(dates, '-10.00', 'Example Supplier'),
				...bills(dates, '-20.00', 'Example Supplier'),
			]);

			const parts = await owner.named('Example Supplier');
			expect(parts.map(({hidden}) => hidden).sort()).toEqual([false, true]);
			expect(parts.map(({key}) => key)).not.toContain(variable.key);
			await owner.hide(parts.find(({hidden}) => hidden)!.key, false).expect(204);
			expect((await owner.named('Example Supplier')).map(({hidden}) => hidden)).toEqual([false, false]);
		});

		it('counts a hidden series again when its payments restart after stopping', async () => {
			const name = 'Example Club Membership';
			const owner = await createSyncedRecurringOwner(
				bills(['2026-04-05', '2026-05-05', '2026-06-05'], '-19.00', name),
			);
			const [{key, status}] = await owner.named(name);
			expect(status).toBe('ENDED');
			await owner.hide(key).expect(204);
			expect(await owner.named(name)).toEqual([expect.objectContaining({key, hidden: true})]);

			await owner.pay(bills(['2026-09-05', '2026-10-05'], '-19.00', name));

			expect(await owner.named(name)).toEqual([expect.objectContaining({key, status: 'ACTIVE', hidden: false})]);
			expect((await owner.expenses()).monthlyTotal).toBe('19.00');
			const [stored, ...others] = await hides().findBy({accountId: owner.id});
			expect(others).toEqual([]);
			expect(stored.seriesKey).toBe(key);
			expect([...stored.transactionIds].sort()).toEqual([...owner.ids].sort());
			await owner.hide(key).expect(204);
			expect(await owner.named(name)).toEqual([expect.objectContaining({key, hidden: true})]);
		});

		it('keeps a series hidden when backfilled history contains an older restart', async () => {
			const name = 'Example Historical Supplier';
			const owner = await createSyncedRecurringOwner(
				bills(['2026-08-05', '2026-09-05', '2026-10-05'], '-20.00', name),
			);
			const [{key}] = await owner.named(name);
			await owner.hide(key).expect(204);

			await owner.pay(bills(['2026-05-05', '2026-06-05', '2026-07-11'], '-10.00', name));

			expect(await owner.named(name)).toEqual([
				expect.objectContaining({amountKind: 'FIXED', transactionCount: 6, hidden: true}),
			]);
		});

		it('adds a stopped series back to the total when its payments restart', async () => {
			const owner = await createSyncedRecurringOwner(
				bills(['2026-03-06', '2026-04-06', '2026-05-06'], '-21.00', 'Example Pool'),
			);
			const stopped = await owner.expenses();
			expect(stopped).toMatchObject({monthlyTotal: '0.00', series: [{status: 'ENDED'}]});

			await owner.pay(bills(['2026-09-06', '2026-10-06'], '-21.00', 'Example Pool'));

			expect(await owner.expenses()).toMatchObject({
				monthlyTotal: '21.00',
				series: [{key: stopped.series[0].key, status: 'ACTIVE', hidden: false}],
			});
		});

		it('keeps a series hidden through a price change without hiding a concurrent plan', async () => {
			const name = 'Example Parallel Memberships';
			const owner = await createSyncedRecurringOwner([
				...monthly('07', '-24.00', name).slice(0, 3),
				...monthly('15', '-96.00', name),
			]);
			const [{key}] = (await owner.named(name)).filter(({monthlyEquivalent}) => monthlyEquivalent === '24.00');
			await owner.hide(key).expect(204);

			await owner.pay(monthly('07', '-48.00', name).slice(3));

			const plans = await owner.named(name);
			expect(plans).toHaveLength(2);
			expect(plans).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						key,
						amountKind: 'FIXED',
						monthlyEquivalent: '48.00',
						transactionCount: 6,
						hidden: true,
					}),
					expect.objectContaining({monthlyEquivalent: '96.00', transactionCount: 6, hidden: false}),
				]),
			);
		});
	});

	describe('when earlier detection rules listed its parts separately', () => {
		it('lists a retail series hidden then as hidden until it is shown again', async () => {
			const name = 'Example Hidden Retail';
			const retail = {category: 'GROCERIES'} as const;
			const owner = await createRecurringOwner([
				...monthly('09', '-12.00', name, retail).slice(0, 3),
				...monthly('09', '-24.00', name, retail).slice(3),
			]);
			expect((await owner.expenses()).series).toEqual([]);
			const rows = await storedRows(owner.ids);
			await storeEarlierHides(owner.id, [owner.ids]);

			const {series, monthlyTotal} = await owner.expenses();

			expect(series).toEqual([expect.objectContaining({name, transactionCount: 6, hidden: true})]);
			expect(monthlyTotal).toBe('0.00');
			expect(await owner.drill(series[0].key)).toEqual([...owner.ids].sort());
			await owner.hide(series[0].key, false).expect(204);
			expect((await owner.expenses()).series).toEqual([]);
			expect(await hides().countBy({accountId: owner.id})).toBe(0);
			expect(await storedRows(owner.ids)).toEqual(rows);
		});

		it.each([
			{hiddenParts: 'both parts', parts: [0, 3]},
			{hiddenParts: 'the first part', parts: [0]},
		])('hides the whole series across names and bank accounts when $hiddenParts was hidden', async ({parts}) => {
			const owner = await createRecurringOwner(
				monthly('07', '-24.00', 'Example Linked Old', {
					description: sepaNaming('Example Linked New'),
				}).slice(0, 3),
				monthly('07', '-48.00', 'Example Linked New').slice(3),
			);
			const rows = await storedRows(owner.ids);
			await storeEarlierHides(
				owner.id,
				parts.map((offset) => owner.ids.slice(offset, offset + 3)),
			);

			const {series, monthlyTotal} = await owner.expenses();

			expect(series).toEqual([
				expect.objectContaining({
					name: 'Example Linked New',
					transactionCount: 6,
					monthlyEquivalent: '48.00',
					hidden: true,
				}),
			]);
			expect(monthlyTotal).toBe('0.00');
			expect(await owner.drill(series[0].key)).toEqual([...owner.ids].sort());
			await owner.hide(series[0].key, false).expect(204);
			expect(await owner.expenses()).toMatchObject({monthlyTotal: '48.00', series: [{hidden: false}]});
			expect(await hides().countBy({accountId: owner.id})).toBe(0);
			expect(await storedRows(owner.ids)).toEqual(rows);
		});

		it.each([
			{hiddenParts: 'both prices', parts: [0, 3]},
			{hiddenParts: 'the first price', parts: [0]},
		])('hides sequential prices as one history when $hiddenParts was hidden', async ({parts}) => {
			const name = 'Example Sequential';
			const owner = await createRecurringOwner([
				...monthly('09', '-24.00', name).slice(0, 3),
				...monthly('09', '-48.00', name).slice(3),
			]);
			const rows = await storedRows(owner.ids);
			await storeEarlierHides(
				owner.id,
				parts.map((offset) => owner.ids.slice(offset, offset + 3)),
			);

			const {series, monthlyTotal} = await owner.expenses();

			expect(series).toEqual([
				expect.objectContaining({
					name,
					amountKind: 'FIXED',
					transactionCount: 6,
					monthlyEquivalent: '48.00',
					hidden: true,
				}),
			]);
			expect(monthlyTotal).toBe('0.00');
			await owner.hide(series[0].key, false).expect(204);
			expect(await owner.expenses()).toMatchObject({monthlyTotal: '48.00', series: [{hidden: false}]});
			expect(await hides().countBy({accountId: owner.id})).toBe(0);
			expect(await storedRows(owner.ids)).toEqual(rows);
		});

		it('shows a merged series again in full when it is shown again', async () => {
			const name = 'Example Internet';
			const owner = await createSyncedRecurringOwner([
				...bills(['2026-01-22', '2026-02-22', '2026-03-22'], '-10.00', name),
				...bills(['2026-04-22', '2026-05-22', '2026-06-22'], '-20.00', name),
			]);
			await storeEarlierHides(owner.id, [owner.ids.slice(0, 3), owner.ids.slice(3)]);
			await owner.pay([
				bill('2026-07-22', '-30.00', name),
				bill('2026-08-22', '-40.00', name),
				bill('2026-09-22', '-50.00', name),
			]);
			const [merged] = await owner.named(name);
			expect(merged).toMatchObject({amountKind: 'VARIABLE', transactionCount: 9, hidden: true});

			await owner.hide(merged.key, false).expect(204);

			expect(await owner.named(name)).toEqual([expect.objectContaining({hidden: false})]);
			expect(await hides().countBy({accountId: owner.id, transactionIds: ArrayContains([owner.ids[0]])})).toBe(0);
		});
	});
});
