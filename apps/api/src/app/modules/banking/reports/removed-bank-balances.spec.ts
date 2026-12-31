import recordedBalances from '../../../../../test/fixtures/balances-without-a-removed-bank.json';
import {
	type SmallHistory,
	amountsOf,
	day,
	onceRemoved,
	secondLinks,
	smallHistory,
	unconnectedStates,
	variedHistory,
	whileLinked,
	withStatementInsideBreak,
	withoutABank,
} from '../../../../../test/utils/balance-histories';

const SEEDS = Array.from({length: 1000}, (_, index) => index + 1);
const DAYS = Array.from({length: 24}, (_, index) => day(index));
const LATER_DAYS = Array.from({length: 36}, (_, index) => day(index));

const describeHistory = (history: SmallHistory) =>
	JSON.stringify(history, (_, value: unknown) => (typeof value === 'bigint' ? String(value) : value));

function firstFailure(findFailure: (history: SmallHistory) => string | undefined) {
	for (const seed of SEEDS) {
		const history = variedHistory(seed);
		const failure = findFailure(history);
		if (failure !== undefined) return {seed, failure, history: describeHistory(history)};
	}
	return undefined;
}

describe('accountStretches, over generated small histories', () => {
	it('changes no known balance of the days the bank covers up to its last fetch when it is removed', () => {
		const findChange = (history: SmallHistory) => {
			const linked = amountsOf(whileLinked(history), history.payments, DAYS);
			const removed = amountsOf(onceRemoved(history), history.payments, DAYS);
			return DAYS.find(
				(each, index) =>
					each >= history.bank.from && linked[index] !== null && linked[index] !== removed[index],
			);
		};

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('moves a removed bank’s days at most once, whatever comes that is not connected to them', () => {
		const findMove = (history: SmallHistory) => {
			const periods = onceRemoved(history).removed.filter(({own}) => own !== null);
			const days = DAYS.filter((each) =>
				periods.some(({from, through}) => each >= (from ?? through) && each <= through),
			);
			const states = unconnectedStates(history).map(({name, account, payments}) => ({
				name,
				amounts: amountsOf(account, payments, days),
			}));
			const [{amounts: moved}] = states;
			return states.find(({amounts}) => moved.some((each, index) => each !== null && each !== amounts[index]))
				?.name;
		};

		expect(firstFailure(findMove)).toBeUndefined();
	});

	it('changes no known balance when the bank is linked and removed again, and settles its days once', () => {
		const findChange = (history: SmallHistory) =>
			secondLinks(history).find(({second, fetched, payments, linked, account, later}) => {
				const known = amountsOf(linked, payments, LATER_DAYS);
				const removed = amountsOf(account, payments, LATER_DAYS);
				if (known.some((amount, index) => amount !== null && amount !== removed[index])) return true;
				const isBlank = !fetched && known.some((amount, index) => amount === null && removed[index] !== null);
				const kept = LATER_DAYS.filter((each) => each <= second.through);
				const [typed, linkedLater] = later.map((state) => amountsOf(state, payments, kept));
				return isBlank || typed.join() !== linkedLater.join();
			})?.name;

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('changes only its own day and those after when a payment arrives after the removal of a bank that sent a booked balance', () => {
		const findChange = (history: SmallHistory) => {
			const {bank, olderBank, payments, statements} = history;
			const day = DAYS.find((each) => each > bank.from && each < bank.through)!;
			const hasStatementAfter = statements.some(({through}) => through >= day);
			if (hasStatementAfter || [bank, bank.before, olderBank].some((each) => each?.booked === null))
				return undefined;
			const typed = unconnectedStates(history).find(({name}) => name.startsWith('nothing else'))!.account;
			const late = {day, units: 700000000n, isStored: true, isFromFile: true};
			const before = amountsOf(typed, payments, DAYS);
			const after = amountsOf(typed, [...payments, late], DAYS);
			return DAYS.find((each, index) => each < day && before[index] !== null && before[index] !== after[index]);
		};

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('leaves the days after a break as they were when a statement that ends inside it is imported', () => {
		const findChange = (history: SmallHistory) => {
			const {bank, payments} = history;
			const days = DAYS.filter((each) => each >= bank.from);
			const before = amountsOf(onceRemoved(history), payments, days).join();
			return withStatementInsideBreak(history)
				.find((account) => amountsOf(account, payments, days).join() !== before)
				?.statements.at(-1)?.from;
		};

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('gives an account that never lost a bank its recorded balances', () => {
		const found = recordedBalances.map((_, index) => {
			const history = {...smallHistory(index + 1), olderBank: null};
			return [whileLinked(history), ...withoutABank(history)].map((account) =>
				amountsOf(account, history.payments, DAYS).join(' '),
			);
		});

		expect(found).toEqual(recordedBalances);
	});
});
