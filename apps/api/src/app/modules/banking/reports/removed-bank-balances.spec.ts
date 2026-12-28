import recordedBalances from '../../../../../test/fixtures/balances-without-a-removed-bank.json';
import {
	type SmallHistory,
	amountsOf,
	connectedStates,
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

function isDecidedByAnother({bank, olderBank, statements}: SmallHistory, last: SmallHistory['bank']): boolean {
	const hasBooked = statements.length > 0 || Boolean(bank.booked ?? bank.before?.booked ?? olderBank?.booked);
	return statements.some(({through}) => through >= last.through) || (last.booked === null && hasBooked);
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
			const {bank} = history;
			const periods = onceRemoved(history).removed.filter(
				({shown, settled}) => shown !== null || settled !== null,
			);
			const days = DAYS.filter((each) =>
				periods.some(({from, through}) => each >= (from ?? through) && each <= through),
			);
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
				isDecidedByAnother(history, bank) ||
				days.every((each, index) => each < bank.from || moved[index] === own[index]);
			return isOwn
				? states.find(({amounts}) => moved.some((each, index) => each !== null && each !== amounts[index]))
						?.name
				: 'not the bank’s own balance';
		};

		expect(firstFailure(findMove)).toBeUndefined();
	});

	it('changes no known balance when the bank is linked and removed again, and settles its days once on its own last balance', () => {
		const findChange = (history: SmallHistory) =>
			secondLinks(history).find(({second, fetched, payments, linked, account, later}) => {
				const known = amountsOf(linked, payments, LATER_DAYS);
				const removed = amountsOf(account, payments, LATER_DAYS);
				if (known.some((amount, index) => amount !== null && amount !== removed[index])) return true;
				const isBlank = !fetched && known.some((amount, index) => amount === null && removed[index] !== null);
				const kept = LATER_DAYS.filter((each) =>
					account.removed.some(({from, through}) => each >= (from ?? through) && each <= through),
				);
				const [typed, linkedLater] = later.map((state) => amountsOf(state, payments, kept));
				const own = amountsOf(
					{
						current: {day: second.through, units: second.booked ?? second.shown, source: 'bank'},
						linked: [],
						removed: [],
						statements: [],
					},
					payments,
					kept,
				);
				const isOwn =
					!fetched ||
					isDecidedByAnother(history, second) ||
					kept.every(
						(each, index) => each < second.from || each > second.through || typed[index] === own[index],
					);
				return isBlank || !isOwn || typed.join() !== linkedLater.join();
			})?.name;

		expect(firstFailure(findChange)).toBeUndefined();
	});

	it('counts the days connected to a newer balance back from it, as if the bank had stayed linked', () => {
		const findDifference = (history: SmallHistory) => {
			const {bank, payments} = history;
			const days = DAYS.filter((each) => each >= bank.from);
			const lacksPayment = payments.some((each) => !each.isStored && each.day > day(20));
			if (lacksPayment) return undefined;
			return connectedStates(history).find(
				({later, asLinked}) =>
					amountsOf(later.account, later.payments, days).join() !==
					amountsOf(asLinked, later.payments, days).join(),
			)?.later.name;
		};

		expect(firstFailure(findDifference)).toBeUndefined();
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
