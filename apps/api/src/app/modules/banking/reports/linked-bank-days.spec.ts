import {addDays} from '@core/time/days';

import {type Ledger, ledger} from '../../../../../test/utils/balance-ledger';
import {BalanceStory, type Link} from '../../../../../test/utils/balance-stories';

const SEEDS = Array.from({length: 1500}, (_, index) => index + 1);
const EVERY_DAY = Array.from({length: 215}, (_, index) => addDays('2020-05-28', index));

const [JUN_15, JUL_20, AUG_10] = ['2020-06-15', '2020-07-20', '2020-08-10'];
const [SEP_10, SEP_15, SEP_20, SEP_21, SEP_29, SEP_30] = [10, 15, 20, 21, 29, 30].map((day) => `2020-09-${day}`);
const [OCT_1, OCT_2, OCT_3, OCT_20, OCT_22] = [1, 2, 3, 20, 22].map((day) => addDays('2020-09-30', day));

const SUMMER: Link = {
	from: '2020-06-02',
	through: SEP_30,
	booked: 900,
	available: 880,
	payments: [
		{day: '2020-06-20', amount: 50},
		{day: SEP_20, amount: -10},
	],
};

const linked = (bank: Link) => new BalanceStory().link(bank);

type Row = [name: string, story: () => BalanceStory, expected: Record<string, number | null>];

describe('The balance of each day beside a linked bank', () => {
	const ONLY_BOOKED: Link = {
		from: SEP_10,
		through: SEP_30,
		booked: 900,
		payments: [
			{day: SEP_10, amount: 10},
			{day: SEP_20, amount: 50},
			{day: SEP_30, amount: -20, isPending: true},
		],
	};
	const FROM_PENDING: Link = {
		from: SEP_30,
		through: SEP_30,
		booked: 900,
		payments: [{day: SEP_29, amount: -20, isPending: true}],
	};
	const CHANGED_BEFORE: Link = {
		from: SEP_10,
		through: SEP_30,
		dated: SEP_29,
		booked: 900,
		payments: [
			{day: SEP_10, amount: 10},
			{day: SEP_30, amount: -20},
		],
	};
	const withTwoStatements = (available: number, balanceOnly?: Link['balanceOnly']) =>
		linked({from: SEP_20, through: OCT_20, available, balanceOnly, payments: [{day: SEP_20, amount: 5}]})
			.statement('2020-08-01', '2020-08-31', 900, [{day: AUG_10, amount: 10}], 910)
			.statement(
				'2020-09-05',
				SEP_30,
				910,
				[
					{day: SEP_10, amount: -10},
					{day: SEP_20, amount: 5},
				],
				905,
			);
	it.each<Row>([
		[
			'it sent only a booked balance, and a payment was pending',
			() => linked(ONLY_BOOKED),
			{[SEP_15]: 850, [SEP_29]: 900, [SEP_30]: 900},
		],
		[
			'it sends only a booked balance, and its last sync brought only that',
			() => linked({...SUMMER, available: undefined, balanceOnly: {day: OCT_3, booked: 880}}),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_2]: null, [OCT_3]: 880},
		],
		[
			'its last sync brought only balances, after one with an available balance',
			() => linked({...SUMMER, balanceOnly: {day: OCT_3, booked: 880, available: 850}}),
			{[JUN_15]: 840, [SEP_30]: 880, [OCT_2]: null, [OCT_3]: 850},
		],
		[
			'its last sync brought only balances, and a statement covers some of its days',
			() => withTwoStatements(1905, {day: OCT_22, available: 1850}),
			{'2020-08-31': 910, [SEP_15]: 900, [SEP_21]: 1905, [OCT_20]: 1905, [OCT_22]: 1850},
		],
		[
			'its last sync brought only a balance, after one whose balance changed last before a payment of its last day',
			() => linked({...CHANGED_BEFORE, balanceOnly: {day: OCT_3, booked: 880}}),
			{[SEP_15]: 900, [SEP_29]: 900, [SEP_30]: 900, [OCT_2]: null, [OCT_3]: 880},
		],
		[
			'its last sync brought only a balance, after one whose balance changed last before a statement’s payment and the first covered day',
			() =>
				linked({
					from: SEP_30,
					through: SEP_30,
					dated: '2020-09-28',
					booked: 900,
					balanceOnly: {day: OCT_3, booked: 880},
				}).statement(SEP_20, SEP_30, 900, [{day: SEP_29, amount: -20}]),
			{[SEP_21]: 900, [SEP_29]: 880, [SEP_30]: 900, [OCT_3]: 880},
		],
		[
			'a second sync of its last day brought the same amount as another kind of balance',
			() => linked({...ONLY_BOOKED, balanceOnly: {day: SEP_30, available: 900}}),
			{[SEP_15]: 850, [SEP_29]: 900, [SEP_30]: 900},
		],
		[
			'a second sync of its last day brought only a balance',
			() => linked({...SUMMER, balanceOnly: {day: SEP_30, booked: 850, available: 830}}),
			{[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 830},
		],
		[
			'its balance has an overdraft, and a statement opens at the closing balance of the one before missing days',
			() => withTwoStatements(1905),
			{'2020-08-31': 910, [SEP_10]: 900, [SEP_15]: 900, [SEP_30]: 1905},
		],
		[
			'it left out a payment, and a statement opens at the closing balance of the one before missing days',
			() => withTwoStatements(925),
			{'2020-08-31': 910, [SEP_10]: 900, [SEP_15]: 900, [SEP_30]: 925},
		],
		[
			'both available balances agree across a break and hold an overdraft',
			() =>
				linked({
					from: SEP_10,
					through: SEP_30,
					booked: 870,
					available: 1870,
					before: {from: '2020-06-02', through: '2020-07-31', booked: 830, available: 1830},
					payments: [
						{day: '2020-06-20', amount: 50},
						{day: SEP_20, amount: 40},
					],
				}),
			{[JUN_15]: 1780, [JUL_20]: 1830, [AUG_10]: 1830, [SEP_15]: 1830, [SEP_30]: 1870},
		],
	])('is the same while the bank is linked and once it is removed when %s', (_name, story, expected) => {
		expect({linked: balancesOn(story(), expected), removed: balancesOn(story().remove(), expected)}).toEqual({
			linked: expected,
			removed: expected,
		});
	});

	it.each<[name: string, bank: Link, day: string, expected: Record<string, number>]>([
		['a later day', ONLY_BOOKED, OCT_2, {[SEP_15]: 850, [SEP_30]: 900, [OCT_1]: 900, [OCT_2]: 880}],
		['the day of the balance', ONLY_BOOKED, SEP_30, {[SEP_15]: 850, [SEP_29]: 900, [SEP_30]: 880, [OCT_1]: 880}],
		['the first covered day', FROM_PENDING, SEP_30, {[SEP_30]: 880, [OCT_1]: 880}],
		['the day before the first covered one', FROM_PENDING, SEP_29, {[SEP_30]: 880, [OCT_1]: 880}],
	])(
		'counts a payment that was pending beside a booked balance from %s, when a file books it then',
		(_name, bank, day, expected) => {
			const story = linked(bank)
				.remove()
				.csv([{day, amount: -20}]);

			expect(balancesOn(story, expected)).toEqual(expected);
		},
	);

	it('is the reported one from its own day on, when a file adds a payment to the covered days after the removal', () => {
		const story = linked(CHANGED_BEFORE)
			.remove()
			.csv([{day: SEP_29, amount: -5}]);
		const expected = {[SEP_15]: 900, [SEP_29]: 900, [SEP_30]: 880, [OCT_1]: 880};

		expect(balancesOn(story, expected)).toEqual(expected);
	});

	it('is the same on the covered days before and after a sync that brings only a balance, over generated histories of payments', () => {
		expect(SEEDS.map(ledger).flatMap(daysChangedByBalanceOnly)).toEqual([]);
	});

	it('is the same before and after the removal of the bank that sent the newest balance, over generated histories of payments', () => {
		expect(SEEDS.map(ledger).flatMap(daysChangedByRemoval)).toEqual([]);
	});
});

function balancesOn(story: BalanceStory, expected: Record<string, number | null>) {
	return Object.fromEntries(Object.keys(expected).map((day) => [day, story.shown(day)]));
}

function daysChangedByRemoval({told}: Ledger, index: number): string[] {
	const story = new BalanceStory();
	return [...told, {remove: true} as const].flatMap((each) => {
		const isRemoval = 'remove' in each;
		if (isRemoval && !story.isLinked()) return [];
		const linked = isRemoval ? story.shownOn(EVERY_DAY) : [];
		const after = story.hears(each).shownOn(isRemoval ? EVERY_DAY : []);
		const before = story.onceCorrected(linked, EVERY_DAY);
		if (!story.hasNewestFromBank()) return [];
		const at = after.findIndex((amount, day) => amount !== before[day]);
		return at < 0 ? [] : `seed ${index + 1}, ${EVERY_DAY[at]}: ${before[at]}, then ${after[at]}`;
	});
}

function daysChangedByBalanceOnly({told}: Ledger, index: number): string[] {
	const first = told.findIndex((each) => 'link' in each && each.link.balanceOnly);
	const synced = told[first];
	if (!synced || !('link' in synced)) return [];
	const {balanceOnly, ...full} = synced.link;
	const {from} = full.before ?? full;
	const days = EVERY_DAY.filter((day) => day >= from && day <= full.through && day < balanceOnly!.day);
	const heard = told.slice(
		first + 1,
		told.findIndex((each) => 'remove' in each),
	);
	const storyOf = (link: Link) =>
		[...told.slice(0, first), {link}, ...heard].reduce((story, each) => story.hears(each), new BalanceStory());
	const withFull = storyOf(full);
	const before = withFull.withListedPending(withFull.shownOn(days), days);
	const after = storyOf(synced.link).shownOn(days);
	const at = days.findIndex((_day, each) => before[each] !== after[each]);
	return at < 0 ? [] : [`seed ${index + 1}, ${days[at]}: ${before[at]}, then ${after[at]}`];
}
