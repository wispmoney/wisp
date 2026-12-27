import beforeRemovedBanks from '../../../../../test/fixtures/balances-without-a-removed-bank.json';
import {
	type SmallHistory,
	amountsOf,
	day,
	laterEvents,
	onceRemoved,
	smallHistory,
	whileLinked,
	withoutABank,
} from '../../../../../test/utils/balance-histories';

const SEEDS = Array.from({length: 1000}, (_, index) => index + 1);
const DAYS = Array.from({length: 24}, (_, index) => day(index));

const describeHistory = (history: SmallHistory) =>
	JSON.stringify(history, (_, value: unknown) => (typeof value === 'bigint' ? String(value) : value));

function failing(check: (history: SmallHistory) => boolean) {
	const seed = SEEDS.find((each) => !check(smallHistory(each)));
	return seed && {seed, history: describeHistory(smallHistory(seed))};
}

describe('accountStretches, over generated small histories', () => {
	it('changes no known balance when the bank is removed', () => {
		const keepsAll = (history: SmallHistory) => {
			const linked = amountsOf(whileLinked(history), history.payments, DAYS);
			const removed = amountsOf(onceRemoved(history), history.payments, DAYS);
			return linked.every((amount, index) => amount === null || amount === removed[index]);
		};

		expect(failing(keepsAll)).toBeUndefined();
	});

	it('leaves the days before the bank’s last one to its last balance, whatever is typed or imported for later', () => {
		const isSettled = (history: SmallHistory) => {
			const {bank, payments} = history;
			const [first, ...others] = laterEvents(history).map((event) =>
				amountsOf(onceRemoved(history, event), [...payments, ...event.payments], DAYS),
			);
			const own = amountsOf(
				{
					current: {day: bank.through, units: bank.booked ?? bank.shown, source: 'bank'},
					removed: [],
					parts: [],
				},
				payments,
				DAYS,
			);
			return (
				others.every((amounts) => amounts.join() === first.join()) &&
				DAYS.every((each, index) => each < bank.from || first[index] === own[index])
			);
		};

		expect(failing(isSettled)).toBeUndefined();
	});

	it('leaves the days of a removed bank that sent booked balances to one of its own once the bank is linked again', () => {
		const isOwn = (history: SmallHistory) => {
			const {olderBank, payments} = history;
			if (!olderBank || olderBank.booked === null) return true;
			const days = DAYS.filter((each) => each >= olderBank.from && each <= olderBank.through);
			const amounts = amountsOf(whileLinked(history), payments, days).join();
			return [olderBank.booked, olderBank.shown].some((units) => {
				const current = {day: olderBank.through, units, source: 'bank' as const};
				return amountsOf({current, removed: [], parts: []}, payments, days).join() === amounts;
			});
		};

		expect(failing(isOwn)).toBeUndefined();
	});

	it('gives an account that never lost a bank the balances it had before removed banks left any', () => {
		const found = beforeRemovedBanks.map((_, index) => {
			const history = {...smallHistory(index + 1), olderBank: null};
			return [whileLinked(history), ...withoutABank(history)].map((account) =>
				amountsOf(account, history.payments, DAYS).join(' '),
			);
		});

		expect(found).toEqual(beforeRemovedBanks);
	});
});
