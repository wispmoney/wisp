import {DataSource} from 'typeorm';

import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';

import {getApp} from '../../setup/e2e.setup';
import {listenOnLoopback} from '../../utils/http-server';
import {
	AS_OF,
	bill,
	bills,
	byName,
	createRecurringOwner,
	createSyncedRecurringOwner,
	monthly,
	storedRows,
} from '../../utils/recurring-utils';
import {refusal} from '../../utils/refusal';

const NEXT_30_DAYS = {asOf: AS_OF, from: AS_OF, to: '2026-11-15'};
const GYM = 'Example Gym';

describe('Cancel a recurring bill', () => {
	jest.setTimeout(30_000);

	beforeAll(listenOnLoopback);

	afterEach(() => jest.restoreAllMocks());

	const cancellations = () => getApp().get(DataSource).getRepository(RecurringSeriesCancellation);

	it('ends a due and a late bill at once, keeps what they paid, and brings both back when taken back', async () => {
		const owner = await createRecurringOwner([
			...monthly('03', '-29.99', GYM),
			...monthly('14', '-10.00', 'Example Streaming').slice(0, 5),
			...monthly('08', '-50.00', 'Example Internet'),
		]);
		const read = async () => ({
			expenses: await owner.expenses(),
			expected: await owner.expected(NEXT_30_DAYS),
			summary: await owner.summary(),
		});
		const before = await read();
		const [gym] = byName(before.expenses.series, GYM);
		const [streaming] = byName(before.expenses.series, 'Example Streaming');
		const [internet] = byName(before.expenses.series, 'Example Internet');
		expect(streaming.flags).toEqual(['LATE']);
		expect(before.expenses).toMatchObject({
			monthlyTotal: '89.99',
			thisMonth: {paid: '79.99', remaining: '10.00'},
		});
		const rows = await storedRows(owner.ids);

		await owner.cancel(gym.key).expect(204);
		await owner.cancel(streaming.key).expect(204);

		const after = await read();
		const cancellation = {on: AS_OF, paidSince: [], answered: []};
		expect(byName(after.expenses.series, GYM)).toEqual([
			{
				...gym,
				status: 'ENDED',
				cancellation,
				thisMonth: {...gym.thisMonth, due: []},
				nextMonth: {paid: [], due: []},
			},
		]);
		expect(byName(after.expenses.series, 'Example Streaming')).toEqual([
			expect.objectContaining({status: 'ENDED', flags: [], cancellation, thisMonth: {paid: [], due: []}}),
		]);
		expect(after.expenses).toMatchObject({
			monthlyTotal: '50.00',
			thisMonth: {paid: '79.99', remaining: '0.00'},
			nextMonth: {remaining: '50.00'},
		});
		expect(after.expected.payments.map(({series}) => series.key)).toEqual([internet.key]);
		expect(after.summary).toMatchObject({flagged: [], upcoming: [{key: internet.key}]});
		expect(await owner.detail(owner.ids[0])).toMatchObject({key: gym.key, status: 'ENDED'});
		expect(await owner.recurringRows()).toEqual([...owner.ids].sort());
		expect(await storedRows(owner.ids)).toEqual(rows);

		await owner.cancel(gym.key, null).expect(204);
		await owner.cancel(streaming.key, null).expect(204);
		expect(await read()).toEqual(before);
	});

	it('tells a payment made after the cancellation, and stays ended until the owner answers', async () => {
		const owner = await createSyncedRecurringOwner(monthly('20', '-29.99', GYM).slice(0, 5));
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-10-05').expect(204);

		const [taken] = await owner.pay([bill('2026-10-16', '-29.99', GYM)]);

		const warned = {
			key,
			status: 'ENDED',
			transactionCount: 6,
			cancellation: {
				on: '2026-10-05',
				paidSince: [{id: taken, date: '2026-10-16', amount: '29.99'}],
				answered: [],
			},
		};
		expect(await owner.named(GYM)).toEqual([expect.objectContaining(warned)]);
		expect((await owner.expenses()).monthlyTotal).toBe('0.00');

		await owner.cancel(key, '2026-10-05', [taken]).expect(204);
		expect(await owner.named(GYM)).toEqual([
			expect.objectContaining({
				status: 'ENDED',
				cancellation: {on: '2026-10-05', paidSince: [], answered: [taken]},
			}),
		]);
		expect(await cancellations().countBy({accountId: owner.id})).toBe(1);
		await owner.cancel(key, '2026-10-05').expect(204);
		expect(await owner.named(GYM)).toEqual([expect.objectContaining(warned)]);

		await owner.cancel(key, null).expect(204);
		expect(await owner.named(GYM)).toEqual([expect.objectContaining({key, status: 'ACTIVE', cancellation: null})]);
		expect((await owner.expenses()).monthlyTotal).toBe('29.99');
	});

	it('tells nothing about a payment made on or before the day of the cancellation that the bank sends later', async () => {
		const owner = await createSyncedRecurringOwner(monthly('12', '-29.99', GYM).slice(0, 4));
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-10-12').expect(204);

		await owner.pay([
			bill('2026-09-12', '-29.99', GYM),
			bill('2026-10-14', '-29.99', GYM, {transactionDate: '2026-10-12'}),
		]);

		expect(await owner.named(GYM)).toEqual([
			expect.objectContaining({
				status: 'ENDED',
				transactionCount: 6,
				lastDate: '2026-10-14',
				cancellation: {on: '2026-10-12', paidSince: [], answered: []},
			}),
		]);
	});

	it('tells a payment the bank sends after the answer, also one made before the answered one', async () => {
		const owner = await createSyncedRecurringOwner(monthly('15', '-29.99', GYM).slice(0, 4));
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-09-05').expect(204);
		const [answered] = await owner.pay([bill('2026-10-15', '-29.99', GYM)]);
		await owner.cancel(key, '2026-09-05', [answered]).expect(204);

		await owner.pay([bill('2026-09-15', '-29.99', GYM)]);

		const [gym] = await owner.named(GYM);
		expect(gym).toMatchObject({status: 'ENDED', cancellation: {on: '2026-09-05', answered: [answered]}});
		expect(gym.cancellation!.paidSince.map(({date}) => date)).toEqual(['2026-09-15']);
	});

	it.each([
		['a monthly bill', monthly('15', '-29.99', GYM).slice(0, 4), '2026-10-15'],
		['a yearly bill paid twice', bills(['2024-10-15', '2025-10-15'], '-29.99', GYM), '2026-10-15'],
	])('tells both payments taken on one day after %s was cancelled', async (_, history, day) => {
		const owner = await createSyncedRecurringOwner(history);
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-09-05').expect(204);

		const taken = await owner.pay([bill(day, '-29.99', GYM), bill(day, '-29.99', GYM)]);

		const [gym] = await owner.named(GYM);
		expect(gym).toMatchObject({key, status: 'ENDED', cancellation: {on: '2026-09-05', answered: []}});
		expect(gym.cancellation!.paidSince.map(({id}) => id).sort()).toEqual([...taken].sort());
		expect(await owner.drill(key)).toEqual([...owner.ids, ...taken].sort());

		await owner.cancel(key, '2026-09-05', taken).expect(204);
		const [answered] = await owner.named(GYM);
		expect(answered).toMatchObject({status: 'ENDED', cancellation: {paidSince: []}});
		expect([...answered.cancellation!.answered].sort()).toEqual([...taken].sort());
	});

	it('keeps a yearly bill paid twice listed and expected when it goes on after all, and cancels it again, without an earlier purchase there', async () => {
		const owner = await createSyncedRecurringOwner(
			bills(['2023-02-02', '2024-10-15', '2025-10-15'], '-29.99', GYM),
		);
		const paid = owner.ids.slice(1);
		expect((await owner.named(GYM))[0].transactionCount).toBe(2);
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-09-05').expect(204);
		const taken = await owner.pay(bills(['2026-10-15', '2026-10-15'], '-29.99', GYM));
		const cancelled = await owner.named(GYM);

		await owner.cancel(key, null).expect(204);

		expect(await owner.named(GYM)).toEqual([
			expect.objectContaining({
				key,
				status: 'ACTIVE',
				cancellation: null,
				nextExpectedDate: '2027-10-15',
				transactionCount: 4,
			}),
		]);
		const nextYear = {asOf: AS_OF, from: '2027-10-01', to: '2027-10-31'};
		expect((await owner.expected(nextYear)).payments.map(({series}) => series.key)).toEqual([key]);

		await owner.cancel(key, '2026-09-05', []).expect(204);
		expect(await owner.named(GYM)).toEqual(cancelled);

		await owner.cancel(key, null).expect(204);
		await owner.cancel(key).expect(204);
		expect(await owner.named(GYM)).toEqual([
			expect.objectContaining({key, status: 'ENDED', cancellation: {on: AS_OF, paidSince: [], answered: []}}),
		]);
		expect(await owner.drill(key)).toEqual([...paid, ...taken].sort());
	});

	it.each([
		['a monthly bill', monthly('08', '-10.00', GYM)],
		['a yearly bill paid twice', bills(['2025-10-08', '2026-10-08'], '-10.00', GYM)],
	])('keeps %s listed when it goes on after all and its payments became ordinary shopping', async (_, history) => {
		const owner = await createRecurringOwner(history);
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key).expect(204);
		for (const id of owner.ids)
			await owner.agent.patch(`/bank-transactions/${id}/category`).send({category: 'GROCERIES'}).expect(200);
		expect(await owner.named(GYM)).toEqual([expect.objectContaining({key, status: 'ENDED'})]);

		await owner.cancel(key, null).expect(204);

		expect(await owner.named(GYM)).toEqual([expect.objectContaining({key, status: 'ACTIVE', cancellation: null})]);
	});

	it('keeps each of several bills listed when later payments hide their rhythm', async () => {
		const names = [GYM, 'Example Museum', 'Example Magazine'];
		const owner = await createSyncedRecurringOwner(
			names.flatMap((name) => bills(['2024-10-15', '2025-10-15'], '-29.99', name)),
		);
		for (const name of names) await owner.cancel((await owner.named(name))[0].key, '2026-09-05').expect(204);
		await owner.pay(names.flatMap((name) => bills(['2026-10-15', '2026-10-15'], '-29.99', name)));

		const {series} = await owner.expenses();

		expect(series.map(({name, transactionCount}) => [name, transactionCount]).sort()).toEqual(
			names.map((name) => [name, 4]).sort(),
		);
	});

	it.each([
		['a monthly bill', monthly('15', '-29.99', GYM).slice(0, 4), '2026-10-15'],
		['a yearly bill paid twice', bills(['2024-10-15', '2025-10-15'], '-29.99', GYM), '2026-10-15'],
	])('tells each payment sent after the answer for %s, on the same day or before it', async (_, history, day) => {
		const owner = await createSyncedRecurringOwner(history);
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key, '2026-09-05').expect(204);
		const [first] = await owner.pay([bill(day, '-29.99', GYM)]);
		await owner.cancel(key, '2026-09-05', [first]).expect(204);

		const sent = await owner.pay([bill(day, '-29.99', GYM), bill(day, '-29.99', GYM)]);
		const [second] = sent.filter((id) => id !== first);

		const told = async () => {
			const [gym] = await owner.named(GYM);
			expect(gym).toMatchObject({key, status: 'ENDED'});
			return {seen: gym.cancellation!.answered, told: gym.cancellation!.paidSince.map(({id}) => id)};
		};
		expect(await told()).toEqual({seen: [first], told: [second]});
		await owner.cancel(key, '2026-09-05', [first, second]).expect(204);
		const [earlier] = await owner.pay([bill('2026-09-20', '-29.99', GYM)]);
		expect(await told()).toEqual({seen: expect.arrayContaining([first, second]), told: [earlier]});

		await owner.cancel(key, null).expect(204);
		expect(await owner.named(GYM)).toEqual([expect.objectContaining({key, status: 'ACTIVE', cancellation: null})]);
		await owner.cancel(key, '2026-09-05', [first, second]).expect(204);
		expect(await told()).toEqual({seen: expect.arrayContaining([first, second]), told: [earlier]});
	});

	it('counts a payment made before the cancellation that the bank sends later, without a warning, for a yearly bill', async () => {
		const owner = await createSyncedRecurringOwner(
			bills(['2024-10-15', '2025-10-15', '2026-10-15'], '-29.99', GYM),
		);
		const [{key}] = await owner.named(GYM);
		await owner.cancel(key).expect(204);

		await owner.pay(bills(['2026-10-15', '2026-10-15'], '-29.99', GYM));

		expect(await owner.named(GYM)).toEqual([
			expect.objectContaining({
				key,
				status: 'ENDED',
				transactionCount: 4,
				cancellation: {on: AS_OF, paidSince: [], answered: []},
			}),
		]);
		expect((await owner.expenses()).thisMonth.paid).toBe('59.98');
	});

	it('keeps two yearly bills of one merchant apart when their payments became ordinary shopping', async () => {
		const owner = await createRecurringOwner(
			bills(['2024-03-10', '2025-03-10', '2024-10-15', '2025-10-15'], '-29.99', GYM),
		);
		const read = async () =>
			(await owner.named(GYM))
				.map(({key, status, transactionCount, lastDate}) => ({key, status, transactionCount, lastDate}))
				.sort((a, b) => a.lastDate.localeCompare(b.lastDate));
		const [spring, autumn] = await read();
		await owner.cancel(spring.key).expect(204);
		await owner.cancel(autumn.key, null).expect(204);
		const answered = await read();
		expect(answered).toEqual([
			{key: spring.key, status: 'ENDED', transactionCount: 2, lastDate: '2025-03-10'},
			{key: autumn.key, status: 'ACTIVE', transactionCount: 2, lastDate: '2025-10-15'},
		]);

		for (const id of owner.ids)
			await owner.agent.patch(`/bank-transactions/${id}/category`).send({category: 'GROCERIES'}).expect(200);

		expect(await read()).toEqual(answered);
	});

	it('stays with the current history when an earlier one is unlinked', async () => {
		const later = 'Example Motion Exampletown';
		const plain = {description: undefined};
		const owner = await createRecurringOwner(
			bills(
				['2025-11-11', '2025-12-11', '2026-01-11', '2026-02-11', '2026-03-11'],
				'-24.00',
				'Example Motion Ltd',
				plain,
			),
			bills(['2026-07-12', '2026-08-12', '2026-09-12', '2026-10-12'], '-25.00', later, plain),
		);
		const [joined] = await owner.named(later);
		expect(joined.continuation).toMatchObject({linked: true});
		await owner.cancel(joined.key).expect(204);
		const [{cancellation: joinedCancellation}] = await owner.named(later);

		await owner.link(joined.key, false).expect(204);

		const [current] = await owner.named(later);
		expect(current).toMatchObject({status: 'ENDED', cancellation: {on: AS_OF}});
		expect(await owner.named('Example Motion Ltd')).toEqual([
			expect.objectContaining({status: 'ENDED', cancellation: null}),
		]);
		await owner.link(current.key, true).expect(204);
		expect(await owner.named(later)).toEqual([
			expect.objectContaining({key: joined.key, status: 'ENDED', cancellation: joinedCancellation}),
		]);
		await owner.link(joined.key, false).expect(204);
		await owner.cancel(current.key, null).expect(204);
		expect((await owner.expenses()).monthlyTotal).toBe('25.00');
	});

	it('keeps one cancellation when two arrive at once', async () => {
		const owner = await createRecurringOwner(monthly('08', '-10.00', GYM));
		const [{key}] = await owner.named(GYM);

		const responses = await Promise.all([owner.cancel(key), owner.cancel(key)]);

		expect(responses.map(({status}) => status)).toEqual([204, 204]);
		expect(await cancellations().countBy({accountId: owner.id})).toBe(1);
	});

	it.each([
		['a day that is none', {cancelledOn: '2026-02-30'}],
		['no day', {}],
		['a payment that is no id', {cancelledOn: AS_OF, answered: ['first']}],
	])('refuses %s', async (_, body) => {
		const owner = await createRecurringOwner(monthly('08', '-10.00', GYM));
		const [{key}] = await owner.named(GYM);

		await owner.agent.patch(`/recurring-series/${key}/cancelled`).send(body).expect(400);

		expect(await cancellations().countBy({accountId: owner.id})).toBe(0);
	});

	it('refuses income', async () => {
		const owner = await createRecurringOwner(monthly('25', '2000.00', 'Example Employer', {category: 'INCOME'}));
		const [{key}] = (await owner.income()).series;

		await owner.cancel(key).expect(400);

		expect((await owner.income()).series).toEqual([
			expect.objectContaining({status: 'ACTIVE', cancellation: null}),
		]);
	});

	it('refuses a bill it does not know', async () => {
		const owner = await createRecurringOwner(monthly('08', '-10.00', GYM));

		await owner.cancel('0'.repeat(32)).expect(404, refusal(404, 'recurring_not_found'));

		expect(await cancellations().countBy({accountId: owner.id})).toBe(0);
	});
});
