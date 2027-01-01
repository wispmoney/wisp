import {addDays} from '@core/time/days';

import {type Ledger, ledger} from '../../../../../test/utils/balance-ledger';
import {BalanceStory, type Link} from '../../../../../test/utils/balance-stories';

const SEEDS = Array.from({length: 1500}, (_, index) => index + 1);
const EVERY_DAY = Array.from({length: 215}, (_, index) => addDays('2020-05-28', index));

const [JUN_15, JUL_20, AUG_10] = ['2020-06-15', '2020-07-20', '2020-08-10'];
const [SEP_10, SEP_15, SEP_20, SEP_29, SEP_30] = [10, 15, 20, 29, 30].map((day) => `2020-09-${day}`);
const [OCT_1, OCT_2, OCT_3, OCT_20] = ['2020-10-01', '2020-10-02', '2020-10-03', '2020-10-20'];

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
	const withTwoStatements = (available: number) =>
		linked({from: SEP_20, through: OCT_20, available, payments: [{day: SEP_20, amount: 5}]})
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
			'its last sync brought only a booked balance',
			() => linked({...SUMMER, balanceOnly: {day: OCT_3, booked: 880}}),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_2]: null, [OCT_3]: 880},
		],
		[
			'a second sync of its last day brought only a balance',
			() => linked({...SUMMER, balanceOnly: {day: SEP_30, booked: 850, available: 830}}),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 830},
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

	it('counts a payment that was pending beside a booked balance from the day a file books it', () => {
		const story = linked(ONLY_BOOKED)
			.remove()
			.csv([{day: OCT_2, amount: -20}]);
		const expected = {[SEP_15]: 850, [SEP_30]: 900, [OCT_1]: 900, [OCT_2]: 880};

		expect(balancesOn(story, expected)).toEqual(expected);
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
		const before = isRemoval ? story.shownOn(EVERY_DAY) : [];
		const after = story.hears(each).shownOn(isRemoval ? EVERY_DAY : []);
		if (!story.hasNewestFromBank()) return [];
		const at = after.findIndex((amount, day) => amount !== before[day]);
		return at < 0 ? [] : `seed ${index + 1}, ${EVERY_DAY[at]}: ${before[at]}, then ${after[at]}`;
	});
}
