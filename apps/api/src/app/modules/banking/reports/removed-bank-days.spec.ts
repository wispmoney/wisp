import {type Ledger, ledger} from '../../../../../test/utils/balance-ledger';
import {BalanceStory, type Link} from '../../../../../test/utils/balance-stories';

const SEEDS = Array.from({length: 1500}, (_, index) => index + 1);

const [JUN_15, JUL_20, JUL_31, AUG_10] = ['2020-06-15', '2020-07-20', '2020-07-31', '2020-08-10'];
const [SEP_10, SEP_15, SEP_24, SEP_28, SEP_29, SEP_30] = [10, 15, 24, 28, 29, 30].map((day) => `2020-09-${day}`);
const [OCT_1, OCT_2, OCT_10, OCT_15, OCT_20] = ['2020-10-01', '2020-10-02', '2020-10-10', '2020-10-15', '2020-10-20'];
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
const [OCT_3, OCT_31] = ['2020-10-03', '2020-10-31'];
const BOOKED = {day: SEP_30, amount: -20};
const withPending = (...days: string[]): Link => ({
	...SUMMER,
	payments: [...SUMMER.payments!, ...days.map((day) => ({day, amount: -20, isPending: true}))],
});
const WITH_BALANCE_ONLY: Link = {...SUMMER, balanceOnly: {day: OCT_3, booked: 880}};
const WITH_RUNNING: Link = {
	...SUMMER,
	payments: [...SUMMER.payments!, {day: SEP_30, amount: -10}],
	runningOn: SEP_30,
};
const ONLY_OVERDRAFT: Link = {...SUMMER, booked: undefined, available: 1900};
const LATE = [{day: SEP_30, amount: 20}];
const MISSED = {day: SEP_30, amount: -31};
const TO_OCTOBER: Link = {...SUMMER, through: '2020-10-01', available: undefined};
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

const PAID_OCT_1 = {day: OCT_1, amount: -30};
const pendingOn = (...days: string[]) => linked(withPending(...days)).remove();
const FOURTEEN = Array.from({length: 14}, (_, index) => ({day: SEP_30, amount: -1 - index}));
const fourteenPending = () => {
	const pending = FOURTEEN.map((payment) => ({...payment, day: SEP_29, isPending: true}));
	return linked({...SUMMER, payments: [...SUMMER.payments!, ...pending]}).remove();
};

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
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'over covered days, with a late payment',
			() => removed().link(OVERLAPPING),
			{[JUN_15]: 860, [SEP_29]: 880, [SEP_30]: 900},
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
		expect(balancesOn(story(), expected)).toEqual(expected);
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
		expect(balancesOn(story(), expected)).toEqual(expected);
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
			{[JUN_15]: 860, [SEP_29]: 920, [SEP_30]: 920},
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
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'of older days, with nothing new',
			() => removed().statement('2020-06-10', '2020-07-10', 860),
			{[JUN_15]: 860, [SEP_30]: 880},
		],
		[
			'of older days, with a payment the bank left out',
			() => removed().statement('2020-06-10', '2020-07-10', 850, [{day: '2020-07-01', amount: 10}]),
			{[JUN_15]: 850, [SEP_30]: 880},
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
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		['while linked', () => linked().statement(SEP_10, SEP_30, 910), {[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 880}],
		[
			'once removed',
			() => linked().statement(SEP_10, SEP_30, 910).remove(),
			{[JUN_15]: 840, [SEP_29]: 880, [SEP_30]: 880},
		],
		[
			'once a balance is typed later',
			() => linked().statement(SEP_10, SEP_30, 910).remove().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900, [DEC_10]: 700},
		],
	])(
		'leaves the days to the bank when it had a statement to the same day before the removal, %s',
		(_name, story, expected) => {
			expect(balancesOn(story(), expected)).toEqual(expected);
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
			{[JUN_15]: 780, [JUL_31]: 830, [AUG_10]: 830, [SEP_15]: 835, [SEP_30]: 855},
		],
	])('counts back on each side of a break with a statement into it %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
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
		expect(balancesOn(story(), expected)).toEqual(expected);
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
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'a payment was pending, and a balance is typed later',
			() => pendingOn(SEP_30).type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900},
		],
		['a payment was pending', () => pendingOn(SEP_30), {[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880}],
		[
			'a payment was pending, and a statement with that payment and a missed one arrives',
			() => pendingOn(SEP_30).statement(SEP_10, OCT_10, 910, [BOOKED, {day: OCT_1, amount: -30}]),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880, [OCT_1]: 850},
		],
		[
			'two payments were pending, and a statement with the later one arrives',
			() =>
				linked({
					...SUMMER,
					payments: [...withPending(SEP_30).payments!, {day: SEP_28, amount: -5, isPending: true}],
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
					.csv([{day: OCT_20, amount: -10}]),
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
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'in the first of two overlapping statements',
			() =>
				pendingOn(SEP_29)
					.statement(SEP_10, OCT_10, 910, [BOOKED, PAID_OCT_1], 850)
					.statement(OCT_1, OCT_31, 880, [PAID_OCT_1, {day: OCT_20, amount: -10}], 840),
			{[JUN_15]: 860, [SEP_28]: 900, [SEP_30]: 880, [OCT_1]: 850, [OCT_20]: 840},
		],
		[
			'a day after the statement’s first day, on which it was made',
			() => pendingOn(SEP_29).statement(SEP_29, OCT_10, 900, [BOOKED, PAID_OCT_1], 850),
			{[JUN_15]: 860, [SEP_28]: 900, [SEP_30]: 880, [OCT_1]: 850},
		],
		[
			'in a statement that starts after it was made, beside a payment the bank had not sent',
			() => pendingOn(SEP_28).statement(SEP_30, OCT_10, 900, [BOOKED, {day: SEP_30, amount: -30}], 850),
			{[JUN_15]: 860, [SEP_24]: 900, [SEP_30]: 850, [OCT_10]: 850},
		],
		[
			'beside another of the same amount that stays open',
			() => pendingOn(SEP_24, SEP_30).statement(SEP_30, OCT_10, 900, [BOOKED], 880),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880, [OCT_10]: 880},
		],
		[
			'and thirteen others are booked with it',
			() => fourteenPending().statement(SEP_30, OCT_10, 900, FOURTEEN, 795),
			{[JUN_15]: 860, [SEP_28]: 900, [SEP_30]: 795, [OCT_10]: 795},
		],
	])('counts a payment that stayed pending from the day a statement books it: %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'a statement brings one it had not sent, dated before its last day',
			() =>
				linked(TO_OCTOBER)
					.remove()
					.statement('2020-09-01', SEP_30, 910, [{day: '2020-09-20', amount: -10}, MISSED])
					.type('2020-10-31', 849),
			{[JUN_15]: 860, '2020-08-31': 910, [SEP_15]: 910, [SEP_29]: 900, [SEP_30]: 869},
		],
		[
			'a file had brought one it never sent, before the removal',
			() => linked().csv([MISSED]).remove().type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 869},
		],
		[
			'a second bank, removed too, sends the same ones again',
			() =>
				removed({
					...OVERLAPPING,
					from: '2020-06-10',
					payments: [...SUMMER.payments!, ...LATE],
					replaced: SUMMER.payments,
				}).type(DEC_27, 700),
			{[JUN_15]: 860, '2020-07-10': 910, [SEP_29]: 900, [SEP_30]: 920, [OCT_15]: 920},
		],
	])('changes only the days from a payment on when %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each<Row>([
		[
			'of a sync without payments to its own day',
			() => linked(WITH_BALANCE_ONLY).remove(),
			{[JUN_15]: 860, [SEP_30]: 900, '2020-10-02': null, [OCT_3]: 880},
		],
		[
			'that is booked off the earlier day the available one beside it is from',
			() =>
				linked({...SUMMER, balanceOnly: {day: OCT_3, booked: 850, available: 880, dated: SEP_30}})
					.remove()
					.type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_30]: 900},
		],
		[
			'that a bank linked again sent before a break, beside a statement over its first days',
			() =>
				removed()
					.link({
						...fetchedOn('2020-12-05', 600),
						before: {from: OCT_1, through: '2020-10-05', booked: 880},
						payments: [{day: '2020-10-05', amount: -20}],
					})
					.statement(SEP_28, '2020-10-02', 900),
			{[JUN_15]: 860, [SEP_30]: 900, '2020-10-02': 900, '2020-10-05': 880, [NOV_1]: null},
		],
		[
			'of a complete statement over the running one of a CSV with only a part of that day',
			() =>
				removed()
					.csv([{day: SEP_30, amount: -10}], {day: SEP_30, amount: 890})
					.statement(SEP_30, SEP_30, 900, [
						{day: SEP_30, amount: -10},
						{day: SEP_30, amount: -20},
					]),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 870},
		],
	])('keeps a balance %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	const SILENT: Link = {...SUMMER, booked: undefined, available: undefined};
	it.each<Row>([
		[
			'a CSV with running balances books the pending payment between two others',
			() =>
				pendingOn(SEP_30).csv(
					[
						{day: OCT_1, amount: 5},
						{day: OCT_2, amount: -20},
						{day: OCT_3, amount: -10},
					],
					{day: OCT_3, amount: 875},
				),
			{[JUN_15]: 860, [SEP_30]: 900, [OCT_1]: 905, [OCT_2]: 885, [OCT_3]: 875},
		],
		[
			'the bank never sent a balance, and one is typed later',
			() => linked(SILENT).remove().type(DEC_27, 700),
			{[JUN_15]: 660, [SEP_30]: 700, [DEC_10]: 700},
		],
		[
			'the account is joined to a bank that sends no balance',
			() => removed().link({from: OCT_10, through: OCT_20}),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900, [OCT_1]: null, [OCT_15]: null},
		],
		[
			'a CSV without balances lists the payment that only the available balance held',
			() => removed().csv([BOOKED]),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 880},
		],
		[
			'a second sync of its last day brought only a balance',
			() => linked({...SUMMER, balanceOnly: {day: SEP_30, booked: 850, available: 830}}).remove(),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 830},
		],
		[
			'a second sync of its last day brought only a balance, and one is typed later',
			() =>
				linked({...SUMMER, balanceOnly: {day: SEP_30, booked: 850, available: 830}})
					.remove()
					.type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 850, [DEC_10]: 700},
		],
		[
			'a later sync without payments brought an available balance of the last day, and one is typed later',
			() =>
				linked({...SUMMER, balanceOnly: {day: OCT_3, dated: SEP_30, booked: 850, available: 860}})
					.remove()
					.type(DEC_27, 700),
			{[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 900, [DEC_10]: 700},
		],
		[
			'the available balance fits a later statement by chance, but not an earlier one',
			() =>
				new BalanceStory()
					.link({
						from: '2020-06-02',
						through: SEP_30,
						available: 1045,
						payments: [
							{day: '2020-06-18', amount: 40},
							{day: '2020-07-13', amount: -15},
							{day: '2020-08-26', amount: 50},
							{day: '2020-09-08', amount: -10},
						],
					})
					.statement('2020-08-15', '2020-09-25', 1025, [
						{day: '2020-08-26', amount: 50},
						{day: '2020-09-08', amount: -10},
						{day: '2020-09-25', amount: -31},
					])
					.remove()
					.statement(OCT_1, OCT_1, 1014, [{day: OCT_1, amount: -15}])
					.type(DEC_27, 1026),
			{[JUN_15]: 1000, [JUL_20]: 1025, [SEP_30]: 1014, [DEC_10]: 1026},
		],
	])('is right on each day when %s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it('takes the opening balance of the next statement on the bank’s last day when nobody lists the payment between them', () => {
		const expected = {[JUN_15]: 860, [SEP_29]: 900, [SEP_30]: 860, [OCT_1]: 860, [OCT_20]: 860};

		expect(balancesOn(removed().statement(OCT_1, OCT_20, 860, [], 860), expected)).toEqual(expected);
	});

	it('is unknown before a payment that no file lists when only a balance with an overdraft was sent', () => {
		const story = linked({...ONLY_OVERDRAFT, available: 1880, payments: withPending(SEP_30).payments})
			.remove()
			.statement(OCT_1, OCT_20, 880, [], 880);
		const expected = {[JUN_15]: null, [SEP_29]: null, [SEP_30]: 880, [OCT_20]: 880};

		expect(balancesOn(story, expected)).toEqual(expected);
	});

	it('stays the booked one on the last day when the next statement has the payment that was pending', () => {
		const story = pendingOn(SEP_30).statement(OCT_1, OCT_20, 900, [{day: '2020-10-02', amount: -20}]);

		expect([SEP_29, SEP_30, OCT_20].map((day) => story.shown(day))).toEqual([900, 900, 880]);
	});

	const withBreak = (available: number): Link => ({
		...WITH_BREAK,
		booked: 870,
		available: 1870,
		before: {...WITH_BREAK.before!, available},
	});
	it.each<Row>([
		[
			'keeps the overdraft over a break that both available balances agree on',
			() => linked(withBreak(1830)).remove(),
			{[JUL_20]: 1830, [AUG_10]: 1830, [SEP_15]: 1830, [SEP_30]: 1870},
		],
		[
			'leaves a break blank that only the booked balances agree on',
			() => linked(withBreak(1810)).remove(),
			{[JUL_20]: 830, [AUG_10]: null, [SEP_15]: 1830, [SEP_30]: 1870},
		],
		[
			'follows the booked balances on both sides of a break once a balance is typed',
			() => linked(withBreak(1810)).remove().type(DEC_27, 700),
			{[JUL_20]: 830, [AUG_10]: 830, [SEP_15]: 830, [SEP_30]: 870},
		],
	])('%s', (_name, story, expected) => {
		expect(balancesOn(story(), expected)).toEqual(expected);
	});

	it.each([
		{closes: '2020-09-26', before: null},
		{closes: '2020-09-25', before: 910},
	])(
		'goes on from a statement that closes on $closes when only an available balance was sent, with $before before it',
		({closes, before}) => {
			const story = linked({...SUMMER, booked: undefined})
				.remove()
				.statement(closes, closes, 900)
				.type(DEC_27, 700);
			const expected = {[SEP_15]: before, [closes]: 900, [SEP_28]: 900, [SEP_30]: 900};

			expect(balancesOn(story, expected)).toEqual(expected);
		},
	);

	it('is what the account held, over generated histories of payments', () => {
		const histories = SEEDS.map(ledger).filter(
			({hasEqualPending, isBookedLate}) => !hasEqualPending && !isBookedLate,
		);

		expect(histories.flatMap(wrongDays)).toEqual([]);
	});
});

function balancesOn(story: BalanceStory, expected: Record<string, number | null>) {
	return Object.fromEntries(Object.keys(expected).map((day) => [day, story.shown(day)]));
}

function wrongDays({told, days}: Ledger): string[] {
	const story = told.reduce((heard, each) => heard.hears(each), new BalanceStory());
	return days.flatMap(({day, amount, canBeBlank, or}) => {
		const shown = story.shown(day);
		const isRight = shown === null ? canBeBlank : shown === amount || shown === or;
		return isRight ? [] : `${day}: ${shown}, not ${amount}, after ${JSON.stringify(told)}`;
	});
}
