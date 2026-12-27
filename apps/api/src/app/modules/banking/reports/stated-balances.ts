import type {BankAccount} from '../bank-account.entity';

export type StatedBalance = {
	bankAccountId: BankAccount['id'];
	day: string;
	amount: string;
	from: string | null;
	opening: string | null;
	reportedByBank: boolean;
};

export type UncoveredDays = {bankAccountId: BankAccount['id']; from: string; to: string};

export type StatedBalances = {balances: StatedBalance[]; gaps: UncoveredDays[]};

export function oneBalancePerDay(newestFirst: readonly StatedBalance[]): StatedBalance[] {
	const byDay = new Map<string, StatedBalance>();
	for (const stated of newestFirst) {
		const known = byDay.get(stated.day);
		if (!known || isLaterStatement(stated, known)) byDay.set(stated.day, stated);
	}
	const kept = [...byDay.values()].map((stated) => fromItsLongestStatement(stated, newestFirst));
	return kept.filter((stated) => !kept.some((later) => isPartOfDay(stated, later)));
}

function isLaterStatement(one: StatedBalance, other: StatedBalance): boolean {
	return one.amount !== other.amount && one.from !== null && (other.from === null || one.from > other.from);
}

function fromItsLongestStatement(stated: StatedBalance, all: readonly StatedBalance[]): StatedBalance {
	return all
		.filter(({day, amount, from}) => day === stated.day && amount === stated.amount && from !== null)
		.reduce((longest, other) => (longest.from === null || other.from! < longest.from ? other : longest), stated);
}

// apps/api/docs/totals-and-reports.md, "Balances over time": a balance stated without its opening one can be from the middle of its day, so the rows win where a later statement holds that day too.
function isPartOfDay(stated: StatedBalance, later: StatedBalance): boolean {
	return (
		stated.opening === null &&
		!stated.reportedByBank &&
		later.day > stated.day &&
		later.from !== null &&
		later.from <= stated.day
	);
}
