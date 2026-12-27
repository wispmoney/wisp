import recordedBalances from '../../../../../test/fixtures/balances-without-a-removed-bank.json';
import {
	type SmallHistory,
	amountsOf,
	connectedStates,
	day,
	onceRemoved,
	smallHistory,
	unconnectedStates,
	variedHistory,
	whileLinked,
	withoutABank,
} from '../../../../../test/utils/balance-histories';

const SEEDS = Array.from({length: 1000}, (_, index) => index + 1);
const DAYS = Array.from({length: 24}, (_, index) => day(index));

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
	it('changes no known balance when the bank is removed', () => {
		const findChange = (history: SmallHistory) => {
			const linked = amountsOf(whileLinked(history), history.payments, DAYS);
			const removed = amountsOf(onceRemoved(history), history.payments, DAYS);
			return DAYS.find((_, index) => linked[index] !== null && linked[index] !== removed[index]);
		};

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('moves a removed bank’s days at most once, to its own last balance, whatever comes that is not connected to them', () => {
		const findMove = (history: SmallHistory) => {
			const {bank, statements} = history;
			const periods = onceRemoved(history).removed.filter(({balance}) => balance !== null);
			const days = DAYS.filter((each) => periods.some(({from, through}) => each >= from && each <= through));
			const states = unconnectedStates(history).map(({name, account, payments}) => ({
				name,
				amounts: amountsOf(account, payments, days),
			}));
			const own = amountsOf(
				{
					current: {day: bank.through, units: bank.booked ?? bank.shown, source: 'bank'},
					linked: [],
					removed: [],
					statements: [],
				},
				history.payments,
				days,
			);
			const [{amounts: moved}] = states;
			const isOwn =
				statements.some(({through}) => through >= bank.through) ||
				days.every((each, index) => each < bank.from || moved[index] === own[index]);
			return isOwn
				? states.find(({amounts}) => moved.some((each, index) => each !== null && each !== amounts[index]))
						?.name
				: 'not the bank’s own balance';
		};

		expect(firstFailure(findMove)).toBeUndefined();
	});

	it('counts the days connected to a newer balance back from it, as if the bank had stayed linked', () => {
		const findDifference = (history: SmallHistory) => {
			const days = DAYS.filter((each) => each >= history.bank.from);
			return connectedStates(history).find(
				({later, asLinked}) =>
					amountsOf(later.account, later.payments, days).join() !==
					amountsOf(asLinked, later.payments, days).join(),
			)?.later.name;
		};

		expect(firstFailure(findDifference)).toBeUndefined();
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
