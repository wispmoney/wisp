import {addDays} from '@core/time/days';

import {BalanceStory, type Link} from '../../../../../test/utils/balance-stories';

const [JUN_15, JUL_20, JUL_31, AUG_10] = ['2020-06-15', '2020-07-20', '2020-07-31', '2020-08-10'];
const [SEP_10, SEP_15, SEP_24, SEP_28, SEP_29, SEP_30] = [10, 15, 24, 28, 29, 30].map((day) => `2020-09-${day}`);
const [OCT_1, OCT_10, OCT_15, OCT_20] = ['2020-10-01', '2020-10-10', '2020-10-15', '2020-10-20'];
const [NOV_1, NOV_9, NOV_10] = ['2020-11-01', '2020-11-09', '2020-11-10'];
const [DEC_1, DEC_10, DEC_15, DEC_27] = ['2020-12-01', '2020-12-10', '2020-12-15', '2020-12-27'];

const SUMMER: Link = {
	from: '2020-06-02',
	through: SEP_30,
	booked: 900,
	available: 880,
	payments: [
		{day: '2020-06-20', amount: 50},
		{day: '2020-09-20', amount: -10},
	],
};
const WITH_BREAK: Link = {
	from: SEP_10,
	through: SEP_30,
	booked: 875,
	available: 855,
	before: {from: '2020-06-02', through: JUL_31, booked: 830},
	payments: [
		{day: '2020-06-20', amount: 50},
		{day: '2020-09-20', amount: 40},
	],
};
const [AUG_31, OCT_3, JAN_5] = ['2020-08-31', '2020-10-03', '2021-01-05'];
const WITH_PENDING: Link = {...SUMMER, payments: [...SUMMER.payments!, {day: SEP_30, amount: -20, isPending: true}]};
const WITH_BALANCE_ONLY: Link = {...SUMMER, balanceOnly: {day: OCT_3, booked: 880}};
const WITH_RUNNING: Link = {
	...SUMMER,
	payments: [...SUMMER.payments!, {day: SEP_30, amount: -10}],
	runningOn: SEP_30,
};
const ONLY_OVERDRAFT: Link = {...SUMMER, booked: undefined, available: 1900};
const LATE = [{day: SEP_30, amount: 20}];
const OVERLAPPING: Link = {from: SEP_15, through: OCT_20, booked: 920, available: 900, payments: LATE};
const fetchedOn = (day: string, booked: number, available?: number): Link => ({
	from: day,
	through: day,
	booked,
	available,
});
const failedOn = (day: string, booked: number | undefined, available?: number): Link => ({
	from: day,
	through: day,
	booked,
	available,
	failed: true,
});
const DATED_BACK: Link = {...failedOn(NOV_10, 900, 880), dated: SEP_30};

const linked = (bank: Link = SUMMER) => new BalanceStory().link(bank);
const removed = (...banks: Link[]) =>
	[SUMMER, ...banks].reduce((story, bank) => story.link(bank).remove(), new BalanceStory());
const withBreakRemoved = () => linked(WITH_BREAK).remove();
const intoBreak = (story: BalanceStory) => story.statement('2020-07-15', AUG_10, 830, [{day: JUL_31, amount: -25}]);
const fileWithOneDayStatement = (from: string) =>
	new BalanceStory()
		.statement('2020-06-10', SEP_24, 900)
		.statement(from, SEP_29, 900, [{day: SEP_29, amount: -30}])
		.type(SEP_29, 850);
const twiceOnOneAccount = () => removed({...SUMMER, booked: 910, available: 890, payments: []});

type Row = [name: string, story: () => BalanceStory, expected: Record<string, number | null>];

describe('The balance of each day around a removed bank', () => {
	it.each<Row>([
		['is linked', () => linked(), {[JUN_15]: 840, [SEP_30]: 880}],
		['is removed', () => removed(), {[JUN_15]: 840, [SEP_30]: 880}],
		[
			'is removed, and a balance is typed later',
			() => removed().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_30]: 900, [DEC_10]: 700},
		],
		[
			'sent no booked balance, and a balance is typed later',
			() =>
				linked({...SUMMER, booked: undefined})
					.remove()
					.type(DEC_27, 700),
			{[JUN_15]: 840, [SEP_30]: 880, [DEC_10]: 700},
		],
		[
			'is removed, and a balance is typed on its last day',
			() => removed().type(SEP_30, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 700},
		],
	])('follows from the bank’s balance when it %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'over covered days, with a late payment',
			() => removed().link(OVERLAPPING),
			{[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 900},
		],
		[
			'over covered days, and is removed before a balance is typed',
			() => removed(OVERLAPPING).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920, [OCT_15]: 920},
		],
		[
			'on the last day, and is removed',
			() => removed(fetchedOn(SEP_30, 900)),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900},
		],
		[
			'on the next day, and is removed',
			() => removed(fetchedOn(OCT_1, 900)),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_1]: 900},
		],
		[
			'on the last day, before 870 is typed that day',
			() => removed(fetchedOn(SEP_30, 900)).type(SEP_30, 870),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 870},
		],
		[
			'on the next day, before 870 is typed that day',
			() => removed(fetchedOn(OCT_1, 900)).type(OCT_1, 870),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_1]: 870},
		],
		[
			'after a gap, with the same balance',
			() => removed().link(fetchedOn(NOV_10, 900)),
			{[SEP_30]: 900, [OCT_15]: 900, [NOV_10]: 900},
		],
		[
			'after a gap, with another balance',
			() => removed().link(fetchedOn(NOV_10, 890)),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_15]: null, [NOV_10]: 890},
		],
	])('counts back when a bank is linked again %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'on the last covered day',
			() => removed().link(failedOn(SEP_30, 900, 880)),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880},
		],
		[
			'on the last covered day, once removed',
			() => removed(failedOn(SEP_30, 900, 880)),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880},
		],
		[
			'on the last covered day, once a balance is typed later',
			() => removed(failedOn(SEP_30, 920)).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920},
		],
		['on the next day', () => removed(failedOn(OCT_1, 900, 880)), {[JUN_15]: 860, [SEP_30]: 900, [OCT_1]: 880}],
		[
			'on the next day, once 870 is typed that day',
			() => removed(failedOn(OCT_1, 900, 880)).type(OCT_1, 870),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_1]: 870},
		],
		[
			'after a gap',
			() => removed(failedOn(NOV_10, 900, 880)),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_15]: null, [NOV_10]: 880},
		],
		[
			'after a gap, once a balance is typed later',
			() => removed(failedOn(NOV_10, 900, 880)).type(DEC_27, 700),
			{[SEP_30]: 900, [OCT_15]: 900, [NOV_10]: 900, [DEC_10]: 700},
		],
		[
			'after a gap, without a booked balance, once one is typed later',
			() => removed(failedOn(NOV_10, undefined, 880)).type(DEC_27, 700),
			{[SEP_30]: 900, [OCT_15]: null, [NOV_10]: 880},
		],
		[
			'with a balance of the last covered day',
			() => removed().link(DATED_BACK),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880, [OCT_15]: 880, [NOV_10]: 880},
		],
		[
			'with a balance of the last covered day, once removed',
			() => removed(DATED_BACK),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880, [OCT_15]: 880, [NOV_10]: 880},
		],
		[
			'with a balance of the last covered day, once one is typed later',
			() => removed(DATED_BACK).type(DEC_27, 700),
			{[SEP_29]: 900, [SEP_30]: 900, [OCT_15]: 700, [NOV_10]: 700},
		],
	])('leaves the days before to the covered ones when payments could not be fetched %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'two that failed',
			() => removed(failedOn(SEP_30, 910, 890), failedOn(SEP_30, 920, 905)),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 905},
		],
		[
			'two that failed, once a balance is typed later',
			() => removed(failedOn(SEP_30, 910, 890), failedOn(SEP_30, 920, 905)).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920},
		],
		[
			'one that failed and then one with payments',
			() => removed(failedOn(SEP_30, 910, 890), fetchedOn(SEP_30, 920, 905)).type(DEC_27, 700),
			{[JUN_15]: 880, [SEP_29]: 920, [SEP_30]: 920},
		],
		[
			'one that failed and then one with a late payment',
			() => removed(failedOn(SEP_30, 880), {...fetchedOn(SEP_30, 920), payments: LATE}).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920},
		],
		[
			'one with a late payment and then one that failed',
			() => removed({...fetchedOn(SEP_30, 920), payments: LATE}, failedOn(SEP_30, 930)).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 930},
		],
		[
			'one with a late payment and then one that failed, once 870 is typed that day',
			() => removed({...fetchedOn(SEP_30, 920), payments: LATE}, failedOn(SEP_30, 930)).type(SEP_30, 870),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 870},
		],
	])('takes the last of several fetches of one day: %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'of older days, with nothing new',
			() => removed().statement('2020-06-10', '2020-07-10', 860),
			{[JUN_15]: 840, [SEP_30]: 880},
		],
		[
			'of older days, with a payment the bank left out',
			() => removed().statement('2020-06-10', '2020-07-10', 850, [{day: '2020-07-01', amount: 10}]),
			{[JUN_15]: 830, [SEP_30]: 880},
		],
		[
			'from covered days on, with a late payment',
			() => removed().statement(SEP_10, OCT_10, 910, LATE),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920, [OCT_1]: 920},
		],
		[
			'after a gap',
			() => removed().statement(DEC_1, DEC_15, 920),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_15]: null, [DEC_10]: 920},
		],
		[
			'to the last covered day',
			() => removed().statement(SEP_10, SEP_30, 910),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900},
		],
		[
			'to the last covered day, with a late payment on top',
			() => removed().statement(SEP_10, SEP_30, 910, LATE),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 920},
		],
		[
			'to the last covered day, with a late payment the balance held',
			() => removed().statement(SEP_10, SEP_30, 890, LATE),
			{[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 900},
		],
		[
			'after a failed fetch, taken back again',
			() => removed(failedOn(NOV_10, 900, 880)).withoutStatement(DEC_1, DEC_15, 900),
			{[JUN_15]: 860, [SEP_30]: 900, [NOV_10]: 880},
		],
		[
			'after a failed fetch',
			() => removed(failedOn(NOV_10, 900, 880)).statement(DEC_1, DEC_15, 900),
			{[JUN_15]: 860, [SEP_30]: 900, [NOV_10]: 900, [DEC_10]: 900},
		],
		[
			'to the day of a failed fetch, once 870 is typed that day',
			() =>
				removed(failedOn(NOV_10, 900, 880))
					.statement(NOV_1, NOV_10, 900)
					.type(NOV_10, 870),
			{[SEP_30]: 900, [NOV_9]: 900, [NOV_10]: 870},
		],
		[
			'to the day of a failed fetch, once a balance is typed later',
			() => removed(failedOn(NOV_10, 1200)).statement(NOV_1, NOV_10, 1200).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_15]: null, [NOV_9]: 1200, [NOV_10]: 1200},
		],
	])('counts back from a statement that arrives after the removal %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		['while linked', () => linked().statement(SEP_10, SEP_30, 900), {[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 880}],
		[
			'once removed',
			() => linked().statement(SEP_10, SEP_30, 900).remove(),
			{[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 880},
		],
		[
			'once a balance is typed later',
			() => linked().statement(SEP_10, SEP_30, 900).remove().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900, [DEC_10]: 700},
		],
	])(
		'leaves the days to the bank when it had a statement to the same day before the removal, %s',
		(_name, story, expected) => {
			expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
		},
	);

	it.each<Row>([
		[
			'that arrives after the removal',
			() => intoBreak(withBreakRemoved()),
			{[JUN_15]: 780, [JUL_20]: 830, [JUL_31]: 805, [AUG_10]: 805, [SEP_30]: 855},
		],
		[
			'while linked',
			() => intoBreak(linked(WITH_BREAK)),
			{[JUN_15]: 780, [JUL_20]: 830, [JUL_31]: 805, [AUG_10]: 805, [SEP_30]: 855},
		],
		[
			'while linked, once removed',
			() => intoBreak(linked(WITH_BREAK)).remove(),
			{[JUN_15]: 780, [JUL_20]: 830, [JUL_31]: 805, [AUG_10]: 805, [SEP_30]: 855},
		],
		[
			'that brings nothing new',
			() => withBreakRemoved().statement('2020-07-15', AUG_10, 830),
			{[JUN_15]: 780, [JUL_31]: 830, [AUG_10]: 830, [SEP_30]: 855},
		],
		[
			'that fills it',
			() => withBreakRemoved().statement('2020-07-15', SEP_15, 830, [{day: '2020-08-20', amount: 5}]),
			{[JUN_15]: 760, [JUL_31]: 810, [AUG_10]: 810, [SEP_15]: 815, [SEP_30]: 855},
		],
	])('counts back on each side of a break with a statement into it %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'a statement of one day after a gap',
			() => fileWithOneDayStatement(SEP_29),
			{[JUN_15]: 900, [SEP_24]: 900, [SEP_28]: 900, [SEP_29]: 850},
		],
		[
			'a statement of several days that follows on',
			() => fileWithOneDayStatement('2020-09-25'),
			{[JUN_15]: 900, [SEP_28]: 900, [SEP_29]: 850},
		],
	])('leaves the days before a typed balance to %s, on an account without a bank', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'stored last',
			() => twiceOnOneAccount().link(fetchedOn(NOV_10, 700)),
			{[JUN_15]: 870, [SEP_30]: 910, [OCT_15]: null},
		],
		[
			'stored first',
			() => twiceOnOneAccount().storedInOtherOrder().link(fetchedOn(NOV_10, 700)),
			{[JUN_15]: 870, [SEP_30]: 910, [OCT_15]: null},
		],
	])('takes the later of two removals with the same days, %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it.each<Row>([
		[
			'a payment was pending, and a balance is typed later',
			() => linked(WITH_PENDING).remove().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900},
		],
		['a payment was pending', () => linked(WITH_PENDING).remove(), {[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880}],
		[
			'a payment was pending, and a statement with that payment and a missed one arrives',
			() =>
				linked(WITH_PENDING)
					.remove()
					.statement(SEP_10, OCT_10, 910, [BOOKED, {day: OCT_1, amount: -30}]),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880, [OCT_1]: 850},
		],
		[
			'two payments were pending, and a statement with the later one arrives',
			() =>
				linked({
					...WITH_PENDING,
					payments: [...WITH_PENDING.payments!, {day: SEP_28, amount: -5, isPending: true}],
				})
					.remove()
					.statement(SEP_10, SEP_30, 910, [BOOKED]),
			{[JUN_15]: 860, [SEP_24]: 900, [SEP_28]: 900, [SEP_30]: 880},
		],
		[
			'its last sync brought only a balance, and a statement to the last covered day arrives',
			() => linked(WITH_BALANCE_ONLY).remove().statement(SEP_10, SEP_30, 910),
			{[JUN_15]: 860, [SEP_30]: 900, '2020-10-02': null, [OCT_3]: 880},
		],
		[
			'its last sync brought only a balance, and one is typed later',
			() => linked(WITH_BALANCE_ONLY).remove().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_30]: 900, '2020-10-02': null, [OCT_3]: 880, [DEC_10]: 700},
		],
		[
			'its payments came with running balances, and a statement to the last day arrives',
			() => linked(WITH_RUNNING).remove().statement(SEP_10, SEP_30, 920),
			{[SEP_29]: 910, [SEP_30]: 900, [OCT_1]: 900},
		],
		[
			'it sent only a balance with an overdraft beside a statement, and one is typed later',
			() => linked(ONLY_OVERDRAFT).statement('2020-06-10', '2020-08-31', 860).remove().type(DEC_27, 700),
			{[JUN_15]: 860, '2020-08-31': 910, [SEP_30]: 900},
		],
		[
			'it sent only an available balance beside a statement to the same day, and one is typed later',
			() =>
				linked({...SUMMER, booked: undefined})
					.statement(SEP_10, SEP_30, 900)
					.remove()
					.type(DEC_27, 700),
			{[JUN_15]: 850, [SEP_30]: 890},
		],
		[
			'a balance is typed on its last day, and a CSV without balances follows',
			() =>
				removed()
					.type(SEP_30, 700)
					.csvWithoutBalances([{day: OCT_20, amount: -10}]),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 700, [OCT_15]: 700, [OCT_20]: 690},
		],
		[
			'its payments were never fetched, and a balance is typed later',
			() =>
				linked(failedOn(NOV_10, 900, 880))
					.remove()
					.type(DEC_27, 700),
			{[OCT_15]: 900, [NOV_10]: 900, [DEC_10]: 700},
		],
	])('is right when the bank is removed after %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual({shown: expected, workedOut: expected});
	});

	it('stays the booked one on the last day when the next statement has the payment that was pending', () => {
		const story = linked(WITH_PENDING)
			.remove()
			.statement(OCT_1, OCT_20, 900, [{day: '2020-10-02', amount: -20}]);

		expect([SEP_29, SEP_30, OCT_20].map((day) => story.shown(day))).toEqual([900, 900, 880]);
	});

	it('follows from the facts in every generated history', () => {
		expect(
			generatedStories()
				.flatMap(({name, story, days}) => differences(name, story, days))
				.slice(0, 5),
		).toEqual([]);
	});
});

function balancesOn(story: BalanceStory, expected: Record<string, number | null>) {
	const read = (balance: (day: string) => number | null) =>
		Object.fromEntries(Object.keys(expected).map((day) => [day, balance(day)]));
	return {shown: read((day) => story.shown(day)), workedOut: read((day) => story.workedOut(day))};
}

type Story = {name: string; story: BalanceStory; days: string[]};

const BALANCES = [{booked: 0}, {available: 0}, {booked: 0, available: -20}, {booked: 0, available: 1000}];
const AGAIN: Array<[from: string, through: string]> = [
	[SEP_30, SEP_30],
	[OCT_1, OCT_1],
	[OCT_1, OCT_20],
	[NOV_10, '2020-11-20'],
	[SEP_15, OCT_20],
	[SEP_15, SEP_30],
];
const CSV = [{day: JAN_5, amount: -10}];
const BOOKED = {day: SEP_30, amount: -20};
const LATER: Array<[name: string, tell: (story: BalanceStory, link: Link) => BalanceStory]> = [
	['nothing', (story) => story],
	['typed that day', (story, {through}) => story.type(through, 700)],
	['typed later', (story) => story.type(DEC_27, 700)],
	[
		'typed that day, then a CSV without balances',
		(story, {through}) => story.type(through, 700).csvWithoutBalances(CSV),
	],
	['typed later, then a CSV without balances', (story) => story.type(DEC_27, 700).csvWithoutBalances(CSV)],
	['a CSV without balances', (story) => story.csvWithoutBalances(CSV)],
	[
		'statement after a gap, then a CSV without balances',
		(story) => story.statement(DEC_1, DEC_15, 920).csvWithoutBalances(CSV),
	],
	['older statement', (story) => story.statement('2020-06-10', '2020-07-10', 860)],
	['statement to 30 September', (story) => story.statement(SEP_10, SEP_30, 910)],
	['statement with a payment of 30 September', (story) => story.statement(SEP_10, SEP_30, 910, [BOOKED])],
	[
		'statement with a payment two days earlier',
		(story) => story.statement(SEP_10, SEP_30, 910, [{...BOOKED, day: SEP_28}]),
	],
	[
		'statement of three months with that payment',
		(story) => story.statement(SEP_10, DEC_15, 910, [BOOKED, {day: NOV_10, amount: -30}]),
	],
	['CSV with that payment, then typed', (story) => story.csvWithoutBalances([BOOKED]).type(DEC_27, 700)],
	['statement after a gap', (story) => story.statement(DEC_1, DEC_15, 920)],
	['statement from the last day on', (story, {through}) => story.statement(through, DEC_15, 940)],
	['statement of the last days', (story, {through}) => story.statement(addDays(through, -3), through, 890)],
];

const FIRST: Array<(link: Link) => Link> = [
	(link) => link,
	({payments = [], ...link}) => ({...link, payments: [...payments, {day: SEP_30, amount: -20, isPending: true}]}),
	({payments = [], ...link}) => ({
		...link,
		payments: [...payments, {day: SEP_30, amount: -10}],
		runningOn: SEP_30,
	}),
	({payments = [], ...link}) => ({
		...link,
		payments: [
			...payments,
			{day: SEP_24, amount: -7, isPending: true},
			{day: SEP_29, amount: -5, isPending: true},
			{day: SEP_30, amount: -20, isPending: true},
		],
	}),
	(link) => ({...link, balanceOnly: {day: OCT_3, booked: link.booked, available: (link.available ?? 900) - 30}}),
	(link) => ({...link, balanceOnly: {day: OCT_3, available: 880}}),
];

function generatedStories(): Story[] {
	const amounts = (kind: (typeof BALANCES)[number], amount: number) =>
		Object.fromEntries(Object.entries(kind).map(([name, more]) => [name, amount + more]));
	const withKind = (link: Link, kind: (typeof BALANCES)[number], amount: number): Link => ({
		...link,
		booked: undefined,
		available: undefined,
		...amounts(kind, amount),
	});
	const banks = AGAIN.flatMap(([from, through]) =>
		BALANCES.flatMap((kind) =>
			[900, 930].flatMap((amount): Link[] => {
				const link = withKind({from, through}, kind, amount);
				const paid = [{day: through, amount: 40}];
				return [
					link,
					{...link, failed: true},
					{...link, payments: paid},
					{...link, payments: paid, runningOn: through},
				];
			}),
		),
	);
	const firsts = FIRST.flatMap((vary) => BALANCES.map((kind) => vary(withKind(SUMMER, kind, 900))));
	const starts = firsts.flatMap((first) => [
		{told: {first}, start: () => linked(first)},
		{told: {first, statement: 'in August'}, start: () => linked(first).statement('2020-06-10', AUG_31, 860)},
	]);
	const alone = starts.map(({told, start}) => ({told: JSON.stringify(told), start, bank: SUMMER}));
	const autumn = {from: SEP_15, through: SEP_30, payments: [{day: '2020-09-20', amount: -10}]};
	const sinceAutumn = FIRST.flatMap((vary) => BALANCES.map((kind) => vary(withKind(autumn, kind, 900)))).map(
		(bank) => ({
			told: JSON.stringify({statement: 'in August', bank}),
			start: () => new BalanceStory().statement('2020-06-10', AUG_31, 910).link(bank),
			bank,
		}),
	);
	const again = starts.flatMap(({told, start}, index) =>
		banks
			.filter((_bank, position) => index < 2 * BALANCES.length || position % 7 === index % 7)
			.filter(({through}) => through >= (told.first.balanceOnly?.day ?? SEP_30))
			.map((bank) => ({told: JSON.stringify({...told, bank}), start: () => start().remove().link(bank), bank})),
	);
	const DAYS = [JUN_15, AUG_31, '2020-09-05', SEP_29, SEP_30, OCT_1, OCT_3, OCT_15];
	return [...alone, ...sinceAutumn, ...again].flatMap(({told, start, bank}) => {
		const days = [...DAYS, bank.through, DEC_10, JAN_5];
		return [
			{name: `${told}, linked`, story: start(), days: days.filter((day) => day <= bank.through)},
			...LATER.map(([then, tell]) => ({
				name: `${told}, then ${then}`,
				story: tell(start().remove(), bank),
				days: then === 'nothing' ? days.filter((day) => day <= bank.through) : days,
			})),
		];
	});
}

function differences(name: string, story: BalanceStory, days: string[]): string[] {
	return days
		.filter((day) => story.shown(day) !== story.workedOut(day))
		.map((day) => `${name} on ${day}: ${story.shown(day)}, worked out ${story.workedOut(day)}`);
}
